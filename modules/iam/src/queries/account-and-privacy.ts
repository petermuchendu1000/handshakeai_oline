/**
 * The page queries of E-09, E-49, E-50 and E-51 (10 §5.2, §9). All of them are "own data only": visibility is
 * RLS, so none of these SQL statements carries a `user_id` filter, and a revoked session reads nothing
 * (I-10-06).
 */
import { defineQuery, fail, isStaff, isSystem, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import {
  GetAccountClosureStatus,
  GetDataExportStatus,
  GetPrivacyOverview,
  GetRecoveryStatus,
  GetSecurityEvents,
  ListContactPoints,
  ListOwnConflictDeclarations,
} from '@pantheons/contracts/iam';
import { findLatestClosure, findLatestExport, findOpenClosure, findOpenExport, findUserAccount } from '../infra/account-repo';
import { listOwnContactPoints } from '../infra/contact-points-repo';
import { listOwnDeclarations } from '../infra/conflicts-repo';
import { listClosureReceipts } from '../infra/deletion-receipts';
import { listOwnSecurityEvents, readPrivacyOverview } from '../infra/privacy-repo';
import { maskAddress } from '../infra/directory-repo';
import { maskPhone } from '../domain/phone';
import { outstandingErasers } from '../domain/registries';
import { readNumber } from '../infra/parameters';
import { IAM_ERRORS } from '../domain/errors';
import { isSignedIn } from '../commands/authorize';

const mask = (kind: 'email' | 'phone', value: string | null): string => (kind === 'phone' ? maskPhone(value ?? '') : maskAddress(value));

/** iam.ListContactPoints (E-09, E-50): the owner's own points, masked, plus whether phones can be verified. */
export const listContactPoints = defineQuery(ListContactPoints, {
  authorize: isSignedIn,
  handler: async (ctx) => {
    const points = await listOwnContactPoints(ctx.tx, mask);
    // E-09 must never look available while no SMS provider is contracted (D-52, 10 §4.9 item 2).
    const flags = await ctx.flags.evaluate(['iam.phone_verification'] as const);
    return ok({ points, phoneVerificationAvailable: flags['iam.phone_verification'] === true });
  },
});

/** iam.GetDataExportStatus (E-49): the one open or latest request, and whether a new one may be asked for. */
export const getDataExportStatus = defineQuery(GetDataExportStatus, {
  authorize: isSignedIn,
  handler: async (ctx) => {
    const [dueHours, minInterval] = await Promise.all([
      readNumber(ctx, 'iam.data_export_due_hours'),
      readNumber(ctx, 'iam.data_export_min_interval_hours'),
    ]);
    if (!dueHours.ok) return dueHours;
    if (!minInterval.ok) return minInterval;
    const userId = ctx.actor.userId as string;
    const open = await findOpenExport(ctx.tx, userId);
    const latest = open ?? (await findLatestExport(ctx.tx, userId));
    const now = Date.parse(ctx.now);
    const canRequest =
      open === null && (latest === null || now - Date.parse(latest.requestedAt) >= minInterval.value * 3_600_000);
    return ok({
      request:
        latest === null
          ? null
          : {
              requestId: latest.requestId,
              status: latest.status,
              requestedAt: latest.requestedAt,
              dueAt: latest.dueAt,
              readyAt: latest.readyAt,
              linkExpiresAt: latest.linkExpiresAt,
              fileSha256: latest.fileSha256,
              downloadCount: latest.downloadCount,
              // The honest state: we promised 48 hours, and this says whether we are late (I-10-16).
              overdue: (latest.status === 'requested' || latest.status === 'preparing') && Date.parse(latest.dueAt) < now,
            },
      dueHours: dueHours.value,
      minIntervalHours: minInterval.value,
      canRequest,
    });
  },
});

/**
 * iam.GetAccountClosureStatus (E-51 and the banner on every page). While a closure is `erasing` it also
 * reports which modules still owe a deletion receipt, which is what the confirmation page shows as "pending"
 * rather than claiming the deletion is finished (D-08, I-10-18).
 */
export const getAccountClosureStatus = defineQuery(GetAccountClosureStatus, {
  authorize: isSignedIn,
  handler: async (ctx) => {
    const coolingOff = await readNumber(ctx, 'iam.deletion_cooling_off_days');
    if (!coolingOff.ok) return coolingOff;
    const userId = ctx.actor.userId as string;
    const open = await findOpenClosure(ctx.tx, userId);
    const closure = open ?? (await findLatestClosure(ctx.tx, userId));
    if (closure === null) return ok({ closure: null, coolingOffDays: coolingOff.value, canSchedule: true });
    const receipts =
      closure.status === 'erasing' || closure.status === 'closed' ? await listClosureReceipts(ctx.tx, closure.closureId) : [];
    const own = receipts.find((r) => r.module === 'iam') ?? null;
    return ok({
      closure: {
        closureId: closure.closureId,
        status: closure.status,
        requestedAt: closure.requestedAt,
        coolingOffEndsAt: closure.coolingOffEndsAt,
        blockers: closure.blockers as Record<string, unknown>[],
        lastCheckedAt: closure.lastCheckedAt,
        deletionReceiptRef: own?.ref ?? null,
        receipts: receipts.map((r) => ({ module: r.module, ref: r.ref, status: r.status, executedAt: r.executedAt })),
        outstandingErasers: closure.status === 'erasing' ? outstandingErasers(receipts.map((r) => r.module)) : [],
      },
      coolingOffDays: coolingOff.value,
      canSchedule: open === null && closure.status !== 'closed',
    });
  },
});

/** iam.GetPrivacyOverview (E-49): what we hold, how long, and what has already been deleted. */
export const getPrivacyOverview = defineQuery(GetPrivacyOverview, {
  authorize: isSignedIn,
  handler: async (ctx) => {
    const account = await findUserAccount(ctx.tx, ctx.actor.userId as string);
    if (account === null) return fail(IAM_ERRORS.notFound);
    const overview = await readPrivacyOverview(ctx.tx, account.practitionerId);
    return ok({ ...overview, retention: [...overview.retention], receipts: [...overview.receipts] });
  },
});

/** iam.GetSecurityEvents (E-50): the last sign-ins, device and MFA changes, exports and pay-method changes. */
export const getSecurityEvents = defineQuery(GetSecurityEvents, {
  authorize: isSignedIn,
  handler: async (ctx, input) => ok({ events: await listOwnSecurityEvents(ctx.tx, ctx.actor.userId as string, input.limit) }),
});

/** iam.ListOwnConflictDeclarations (E-55, A-29): what this person has declared, including their own note. */
export const listOwnConflictDeclarations = defineQuery(ListOwnConflictDeclarations, {
  authorize: isSignedIn,
  handler: async (ctx, input) => ok({ declarations: await listOwnDeclarations(ctx.tx, input.limit) }),
});

/**
 * iam.GetRecoveryStatus (10 §4.11; A-21 release panel, called by 19).
 *
 * What the reviewer required after a protective lock, and what 10 can confirm has been done. Two of the
 * three facts are 10's own; the payout confirmation is 17's, so it answers `null` — "not confirmed here" —
 * and stays in `outstanding`. A release panel that gated on a `false` we invented, or on a `true` nobody
 * checked, would let an account back in on an unverified fact; failing closed is the only safe default
 * for a control that exists because the account may have been taken over.
 *
 * Reading through the `security definer` user helper is not needed: ops staff hold `accounts:read` and the
 * `users__select__staff` policy already covers them, and the query refuses a non-staff caller outright.
 */
export const getRecoveryStatus = defineQuery(GetRecoveryStatus, {
  authorize: (actor) => isStaff(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const userId =
      input.userId ??
      (input.practitionerId === undefined
        ? null
        : ((
            await sqlOf(ctx.tx)<{ user_id: string }[]>`select user_id from profile.practitioners where id = ${input.practitionerId}`
          )[0]?.user_id ?? null));
    if (userId === null) return fail(IAM_ERRORS.notFound);
    // `since` is the moment the lock was applied. Counting a step done before it would release the lock on
    // the attacker's own authenticator, so a step only counts when it is newer than the lock.
    const since = input.since ?? null;
    const rows = await sqlOf(ctx.tx)<
      { protective_lock_id: string | null; lock_recovery_requirements: Record<string, boolean> | null; mfa_reenrolled: boolean; verified_contact_points: number }[]
    >`
      select u.protective_lock_id, u.lock_recovery_requirements,
             (u.mfa_enrolled_at is not null and (${since}::timestamptz is null or u.mfa_enrolled_at > ${since}::timestamptz))
               as mfa_reenrolled,
             (select count(*) from iam.contact_points cp
               where cp.user_id = u.id and cp.status = 'verified'
                 and (${since}::timestamptz is null or cp.verified_at > ${since}::timestamptz))::int
               as verified_contact_points
        from iam.users u
       where u.id = ${userId}`;
    const row = rows[0];
    if (row === undefined) return fail(IAM_ERRORS.notFound);
    const set = row.lock_recovery_requirements ?? {};
    const requirements = {
      mfaReenrol: set['mfa_reenrol'] === true,
      reverifyContactPoints: set['reverify_contact_points'] === true,
      confirmPayoutMethod: set['confirm_payout_method'] === true,
    };
    const met = {
      mfaReenrol: requirements.mfaReenrol ? row.mfa_reenrolled : null,
      reverifyContactPoints: requirements.reverifyContactPoints ? row.verified_contact_points > 0 : null,
      // 17 owns the payout-method confirmation; 10 never claims it either way.
      confirmPayoutMethod: null,
    };
    const outstanding: ('mfa_reenrol' | 'reverify_contact_points' | 'confirm_payout_method')[] = [];
    if (requirements.mfaReenrol && met.mfaReenrol !== true) outstanding.push('mfa_reenrol');
    if (requirements.reverifyContactPoints && met.reverifyContactPoints !== true) outstanding.push('reverify_contact_points');
    if (requirements.confirmPayoutMethod && met.confirmPayoutMethod !== true) outstanding.push('confirm_payout_method');
    return ok({ userId, lockId: row.protective_lock_id, locked: row.protective_lock_id !== null, requirements, met, outstanding });
  },
});
