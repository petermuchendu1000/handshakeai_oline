/**
 * The page queries of E-09, E-49, E-50 and E-51 (10 §5.2, §9). All of them are "own data only": visibility is
 * RLS, so none of these SQL statements carries a `user_id` filter, and a revoked session reads nothing
 * (I-10-06).
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import {
  GetAccountClosureStatus,
  GetDataExportStatus,
  GetPrivacyOverview,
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
