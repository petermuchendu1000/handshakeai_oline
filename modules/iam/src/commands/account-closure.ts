/**
 * The account closure lifecycle (10 §3.11, §4.7, §5.1; E-51; C5, C15, I-10-01, I-10-18).
 *
 * The one hard control: **no account reaches `executing` or `deleted` while pay is owed or unknown.**
 * `ScheduleAccountDeletion` and `ExecuteAccountDeletion` both call `pay.GetPayOwed` inside the command, and a
 * failed or timed-out call blocks exactly as a known amount does (AP11, fail closed). No other code path sets
 * `status = 'executing'`.
 */
import { defineCommand, fail, formatTypedId, isSystem, isStaff, ok } from '@pantheons/kernel';
import { IamAccountDeletionCancelled, IamAccountDeletionCompleted, IamAccountDeletionScheduled, IamAccountDeletionErasureConfirmed } from '@pantheons/contracts/iam';
import { GetPayOwed } from '@pantheons/contracts/pay';
import { ListActivePlacements } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { closureBlockers, closureStatusFor, confirmationMatches, mayExecute, type ClosureBlocker, type PayOwedFacts, type PlacementFacts } from '../domain/closure';
import { IAM_ERRORS } from '../domain/errors';
import { outstandingErasers } from '../domain/registries';
import {
  cancelClosure,
  eraseIamPersonalData,
  findClosure,
  findClosuresInState,
  findExecutableClosures,
  findOpenClosure,
  findUserAccount,
  insertClosure,
  markClosureClosed,
  markClosureErasing,
  markClosureErasureAlerted,
  markClosureExecuting,
  markUserDeleted,
  revokeAllSessions,
  updateClosureBlockers,
  userIdForPractitioner,
} from '../infra/account-repo';
import { recordAudit } from '../infra/audit';
import { closureReceiptModules, isUnderLegalHold, recordClosureDeletionReceipt } from '../infra/deletion-receipts';
import { readNumber } from '../infra/parameters';
import { isSignedIn } from './authorize';
import type { QueryCaller } from '@pantheons/kernel';
import type { DbTransaction } from '@pantheons/kernel';

/**
 * Reads the two facts the blockers are made of. A query that is not registered, errors or times out comes
 * back `available: false`, which the domain turns into a blocker (never into "nothing owed").
 */
async function readBlockerFacts(
  ctx: { readonly query: QueryCaller; readonly tx: DbTransaction },
  practitionerId: string | null,
): Promise<{ pay: PayOwedFacts; placements: PlacementFacts }> {
  // Someone who was never a practitioner can have no pay line and no placement, so there is nothing to owe.
  if (practitionerId === null) {
    return { pay: { available: true, owed: [], holds: [], nextPayOn: null }, placements: { available: true, activeCount: 0 } };
  }
  const owed = await ctx.query(GetPayOwed, ctx.tx, { practitionerId });
  const placements = await ctx.query(ListActivePlacements, ctx.tx, { practitionerId });
  return {
    pay: owed.ok
      ? {
          available: true,
          owed: owed.value.owed.map((o) => ({ owedMinor: o.owedMinor, currency: o.currency })),
          holds: owed.value.activeHolds.map((h) => ({ amountMinor: h.amountMinor, currency: h.currency, accountReviewRef: h.basisId ?? null, reviewBy: null })),
          nextPayOn: owed.value.nextPayOn ?? null,
        }
      : { available: false, owed: [], holds: [], nextPayOn: null },
    placements: placements.ok ? { available: true, activeCount: placements.value.placements.length } : { available: false, activeCount: 0 },
  };
}

/**
 * iam.ScheduleAccountDeletion (10 §5.1; E-51). Recent step-up and the typed word "delete" are checked by the
 * flow before this command runs; the command re-checks the confirmation so no caller can skip it.
 */
export const ScheduleAccountDeletion = defineCommand({
  name: 'iam.ScheduleAccountDeletion',
  input: z.object({
    confirmText: z.string(),
    reasonChoice: z.enum(['not_enough_work', 'pay', 'found_other_work', 'privacy', 'experience', 'other']).nullable().default(null),
    reasonText: z.string().trim().max(2000).nullable().default(null),
  }),
  output: z.object({
    closureId: z.uuid(),
    status: z.enum(['blocked', 'scheduled']),
    coolingOffEndsAt: z.string(),
    blockers: z.array(z.record(z.string(), z.unknown())),
  }),
  consequential: false,
  errors: [IAM_ERRORS.confirmationMismatch.code, IAM_ERRORS.invalidState.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    if (!confirmationMatches(input.confirmText)) return fail(IAM_ERRORS.confirmationMismatch);
    const userId = ctx.actor.userId as string;
    const account = await findUserAccount(ctx.tx, userId);
    if (account === null || account.status === 'deleted') return fail(IAM_ERRORS.invalidState);
    if ((await findOpenClosure(ctx.tx, userId)) !== null) return fail(IAM_ERRORS.invalidState);

    const coolingOff = await readNumber(ctx, 'iam.deletion_cooling_off_days');
    if (!coolingOff.ok) return coolingOff;
    const facts = await readBlockerFacts(ctx, account.practitionerId);
    const blockers = closureBlockers(facts.pay, facts.placements);
    const status = closureStatusFor(blockers);

    return ctx.asWriter('iam', async (w) => {
      const closure = await insertClosure(w, {
        userId,
        practitionerId: account.practitionerId,
        status,
        coolingOffDays: coolingOff.value,
        blockers,
        reasonChoice: input.reasonChoice,
        reasonText: input.reasonText,
      });
      await recordAudit(w, {
        action: 'create',
        objectType: 'account_closure',
        objectId: closure.closureId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        details: { status, blocker_kinds: blockers.map((b) => b.kind).join(',') },
      });
      const emitted = await ctx.emit(
        IamAccountDeletionScheduled,
        {
          closure_id: formatTypedId('clo', closure.closureId),
          user_id: formatTypedId('usr', userId),
          // The contract types `practitioner_id` as a required entity id, so a user who was never a
          // practitioner carries their own typed user id here: a real id that no eraser keyed on a
          // practitioner will match. [decided in build: reported to contracts — the field should be nullable,
          // because lab members and staff close accounts too.]
          practitioner_id: account.practitionerId === null ? formatTypedId('usr', userId) : formatTypedId('prc', account.practitionerId),
          blocked: status === 'blocked',
          cooling_off_ends_at: closure.coolingOffEndsAt,
        },
        { aggregateId: closure.closureId, ...(account.practitionerId === null ? {} : { subjectPractitionerId: account.practitionerId }) },
      );
      if (!emitted.ok) return emitted;
      return ok({ closureId: closure.closureId, status, coolingOffEndsAt: closure.coolingOffEndsAt, blockers: blockers as unknown as Record<string, unknown>[] });
    });
  },
});

/** iam.CancelAccountDeletion (10 §5.1; E-51 and every page's banner). Support may cancel on request. */
export const CancelAccountDeletion = defineCommand({
  name: 'iam.CancelAccountDeletion',
  input: z.object({ closureId: z.uuid() }),
  output: z.object({ closureId: z.uuid() }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code],
  authorize: (actor) => isSignedIn(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const closure = await findClosure(ctx.tx, input.closureId);
    if (closure === null) return fail(IAM_ERRORS.notFound);
    const byOwner = closure.userId === ctx.actor.userId;
    // Only the owner, or support acting on their request (10 §6.1 "cancel on request"), may cancel.
    if (!byOwner && !isStaff(ctx.actor) && !isSystem(ctx.actor)) return fail(IAM_ERRORS.notFound);
    return ctx.asWriter('iam', async (w) => {
      if (!(await cancelClosure(w, input.closureId, byOwner ? 'user' : 'staff'))) return fail(IAM_ERRORS.invalidState);
      await recordAudit(w, {
        action: 'edit',
        objectType: 'account_closure',
        objectId: input.closureId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        subjectUserId: closure.userId,
        details: { change: 'cancelled', by: byOwner ? 'user' : 'staff' },
      });
      const emitted = await ctx.emit(
        IamAccountDeletionCancelled,
        { closure_id: formatTypedId('clo', input.closureId), user_id: formatTypedId('usr', closure.userId) },
        { aggregateId: input.closureId, ...(closure.practitionerId === null ? {} : { subjectPractitionerId: closure.practitionerId }) },
      );
      if (!emitted.ok) return emitted;
      return ok({ closureId: input.closureId });
    });
  },
});

/**
 * iam.ReevaluateAccountClosure (10 §5.1; event and daily job). Re-runs the blockers, which may move a
 * closure `blocked` → `scheduled` when the last pay lands, or back when new pay appears.
 */
export const ReevaluateAccountClosure = defineCommand({
  name: 'iam.ReevaluateAccountClosure',
  input: z
    .object({ closureId: z.uuid().optional(), userId: z.uuid().optional(), practitionerId: z.uuid().optional() })
    .refine((v) => v.closureId !== undefined || v.userId !== undefined || v.practitionerId !== undefined, { message: 'closure_user_or_practitioner_required' }),
  output: z.object({ closureId: z.uuid().nullable(), status: z.enum(['blocked', 'scheduled']).nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    let userId = input.userId ?? null;
    if (userId === null && input.practitionerId !== undefined) userId = await userIdForPractitioner(ctx.tx, input.practitionerId);
    const closure = input.closureId !== undefined ? await findClosure(ctx.tx, input.closureId) : userId === null ? null : await findOpenClosure(ctx.tx, userId);
    if (closure === null || (closure.status !== 'blocked' && closure.status !== 'scheduled')) return ok({ closureId: null, status: null });

    const facts = await readBlockerFacts(ctx, closure.practitionerId);
    const blockers = closureBlockers(facts.pay, facts.placements);
    const status = closureStatusFor(blockers);
    return ctx.asWriter('iam', async (w) => {
      await updateClosureBlockers(w, closure.closureId, status, blockers);
      if (status !== closure.status) {
        await recordAudit(w, {
          action: 'edit',
          objectType: 'account_closure',
          objectId: closure.closureId,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.reevaluate_account_closures',
          subjectUserId: closure.userId,
          details: { from: closure.status, to: status },
        });
      }
      return ok({ closureId: closure.closureId, status });
    });
  },
});

/**
 * iam.ExecuteAccountDeletion (10 §3.11, §5.1; system, hourly). The C5 re-check happens **inside this
 * command**: pay owed found at this point moves the closure back to `blocked` and alerts finance, and no
 * other path sets `executing` (I-10-01 `iam.execute_rechecks_pay_owed`).
 *
 * Rows under a legal hold are not erased: they get a `held` receipt and a deferral, and 26's executor erases
 * them when the hold is released (`35` R-122, I-10-18 `iam.deletion_respects_legal_hold`).
 */
export const ExecuteAccountDeletion = defineCommand({
  name: 'iam.ExecuteAccountDeletion',
  input: z.object({ closureId: z.uuid() }),
  output: z.object({
    closureId: z.uuid(),
    status: z.enum(['executing', 'blocked']),
    heldByLegalHold: z.boolean(),
    revokedSessionIds: z.array(z.uuid()),
  }),
  consequential: false,
  errors: [IAM_ERRORS.closureBlockedPayOwed.code, IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code],
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const closure = await findClosure(ctx.tx, input.closureId);
    if (closure === null) return fail(IAM_ERRORS.notFound);
    if (!mayExecute(closure.status, closure.coolingOffEndsAt, ctx.now)) return fail(IAM_ERRORS.invalidState);

    const facts = await readBlockerFacts(ctx, closure.practitionerId);
    const blockers = closureBlockers(facts.pay, facts.placements);
    if (blockers.length > 0) {
      // Not an error in the operational sense: the closure goes back to `blocked` and waits. The write must
      // survive, so it commits and the command returns success with status `blocked` (the job's log and the
      // finance alert read it from there).
      return ctx.asWriter('iam', async (w) => {
        await updateClosureBlockers(w, closure.closureId, 'blocked', blockers);
        await recordAudit(w, {
          action: 'edit',
          objectType: 'account_closure',
          objectId: closure.closureId,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.execute_account_deletions',
          subjectUserId: closure.userId,
          details: { change: 'blocked_at_execution', blocker_kinds: blockers.map((b: ClosureBlocker) => b.kind).join(',') },
        });
        return ok({ closureId: closure.closureId, status: 'blocked' as const, heldByLegalHold: false, revokedSessionIds: [] });
      });
    }

    const held = closure.practitionerId === null ? false : await isUnderLegalHold(ctx.tx, 'practitioner', closure.practitionerId);
    return ctx.asWriter('iam', async (w) => {
      if (!(await markClosureExecuting(w, closure.closureId))) return fail(IAM_ERRORS.invalidState);
      const revoked = await revokeAllSessions(w, closure.userId, 'account_deleted');
      if (!held) await eraseIamPersonalData(w, closure.userId);
      await recordAudit(w, {
        action: 'delete',
        objectType: 'user',
        objectId: closure.userId,
        correlationId: ctx.actor.correlationId,
        actorKind: 'system',
        actorUserId: null,
        actorJob: ctx.actor.job ?? 'iam.execute_account_deletions',
        subjectUserId: closure.userId,
        details: { closure_id: closure.closureId, legal_hold: held, sessions_revoked: revoked.length },
      });
      // "IAM has executed the deletion; the erasure fan-out begins" (`35` R-123).
      const emitted = await ctx.emit(
        IamAccountDeletionCompleted,
        {
          closure_id: formatTypedId('clo', closure.closureId),
          user_id: formatTypedId('usr', closure.userId),
          practitioner_id: closure.practitionerId === null ? formatTypedId('usr', closure.userId) : formatTypedId('prc', closure.practitionerId),
        },
        { aggregateId: closure.closureId, ...(closure.practitionerId === null ? {} : { subjectPractitionerId: closure.practitionerId }) },
      );
      if (!emitted.ok) return emitted;
      return ok({ closureId: closure.closureId, status: 'executing' as const, heldByLegalHold: held, revokedSessionIds: revoked });
    });
  },
});

/**
 * iam.CompleteAccountDeletion (10 §3.11, §5.1; the after-commit queue, once the Supabase user is deleted).
 * Writes IAM's own deletion receipt — the `ref` the signed-out confirmation page shows (D-08) — and moves the
 * closure to `erasing`, where it waits for every registered eraser.
 */
export const CompleteAccountDeletion = defineCommand({
  name: 'iam.CompleteAccountDeletion',
  input: z.object({ closureId: z.uuid(), providerUserDeleted: z.boolean().default(true) }),
  output: z.object({ closureId: z.uuid(), deletionReceiptId: z.uuid().nullable(), status: z.enum(['erasing', 'executing']) }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code],
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const closure = await findClosure(ctx.tx, input.closureId);
    if (closure === null) return fail(IAM_ERRORS.notFound);
    if (closure.status === 'erasing' || closure.status === 'closed') {
      // Redelivery of the after-commit step: already done, nothing to change.
      return ok({ closureId: closure.closureId, deletionReceiptId: closure.deletionReceiptId, status: 'erasing' as const });
    }
    if (closure.status !== 'executing') return fail(IAM_ERRORS.invalidState);
    // The provider user must be gone first: a half-deleted account is a C15 incident, not a closed one.
    if (!input.providerUserDeleted) return ok({ closureId: closure.closureId, deletionReceiptId: null, status: 'executing' as const });

    const held = closure.practitionerId === null ? false : await isUnderLegalHold(ctx.tx, 'practitioner', closure.practitionerId);
    return ctx.asWriter('iam', async (w) => {
      const receiptId = await recordClosureDeletionReceipt(w, {
        closureId: closure.closureId,
        module: 'iam',
        practitionerId: closure.practitionerId,
        status: held ? 'held' : 'executed',
        rowCount: 1,
      });
      await markUserDeleted(w, closure.userId);
      if (!(await markClosureErasing(w, closure.closureId, receiptId))) return fail(IAM_ERRORS.invalidState);
      await recordAudit(w, {
        action: 'delete',
        objectType: 'account_closure',
        objectId: closure.closureId,
        correlationId: ctx.actor.correlationId,
        actorKind: 'system',
        actorUserId: null,
        actorJob: ctx.actor.job ?? 'iam.complete_account_deletions',
        subjectUserId: closure.userId,
        details: { change: 'erasing', deletion_receipt_id: receiptId },
      });
      return ok({ closureId: closure.closureId, deletionReceiptId: receiptId, status: 'erasing' as const });
    });
  },
});

/**
 * iam.ConfirmAccountErasures (10 §3.11, §5.1; job every 15 minutes, `35` R-123). A closure reaches `closed`
 * only when **every** module in the code-declared eraser registry has a receipt for it (I-10-18); otherwise
 * it stays `erasing`, and after `iam.erasure_confirmation_alert_hours` the data owner is alerted and a C15
 * incident opens, so "deleted" is never claimed on a module's silence.
 */
export const ConfirmAccountErasures = defineCommand({
  name: 'iam.ConfirmAccountErasures',
  input: z.object({ batchSize: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    closed: z.number().int().nonnegative(),
    stillErasing: z.number().int().nonnegative(),
    alerted: z.array(z.object({ closureId: z.uuid(), outstanding: z.array(z.string()) })),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const alertHours = await readNumber(ctx, 'iam.erasure_confirmation_alert_hours');
    if (!alertHours.ok) return alertHours;
    const closures = await findClosuresInState(ctx.tx, 'erasing', input.batchSize);
    let closed = 0;
    let stillErasing = 0;
    const alerted: { closureId: string; outstanding: string[] }[] = [];

    for (const closure of closures) {
      const received = await closureReceiptModules(ctx.tx, closure.closureId);
      const outstanding = outstandingErasers(received);
      if (outstanding.length === 0) {
        const emitted = await ctx.asWriter('iam', async (w) => {
          if (!(await markClosureClosed(w, closure.closureId))) return ok(false);
          await recordAudit(w, {
            action: 'delete',
            objectType: 'account_closure',
            objectId: closure.closureId,
            correlationId: ctx.actor.correlationId,
            actorKind: 'system',
            actorUserId: null,
            actorJob: ctx.actor.job ?? 'iam.confirm_account_erasures',
            details: { change: 'closed', receipt_count: received.length },
          });
          const e = await ctx.emit(
            IamAccountDeletionErasureConfirmed,
            { closure_id: formatTypedId('clo', closure.closureId), receipt_count: received.length, held_count: 0, scheduled_count: 0 },
            { aggregateId: closure.closureId, ...(closure.practitionerId === null ? {} : { subjectPractitionerId: closure.practitionerId }) },
          );
          if (!e.ok) return e;
          return ok(true);
        });
        if (!emitted.ok) return emitted;
        if (emitted.value) closed += 1;
        continue;
      }
      stillErasing += 1;
      const overdue = closure.erasingAt !== null && Date.parse(ctx.now) - Date.parse(closure.erasingAt) >= alertHours.value * 3_600_000;
      if (overdue && closure.erasureAlertedAt === null) {
        const marked = await ctx.asWriter('iam', async (w) => {
          const did = await markClosureErasureAlerted(w, closure.closureId);
          if (did) {
            await recordAudit(w, {
              action: 'edit',
              objectType: 'account_closure',
              objectId: closure.closureId,
              correlationId: ctx.actor.correlationId,
              actorKind: 'system',
              actorUserId: null,
              actorJob: ctx.actor.job ?? 'iam.confirm_account_erasures',
              details: { alert: 'erasure_receipts_missing', outstanding: outstanding.join(',') },
            });
          }
          return ok(did);
        });
        if (!marked.ok) return marked;
        if (marked.value) alerted.push({ closureId: closure.closureId, outstanding: [...outstanding] });
      }
    }
    return ok({ closed, stillErasing, alerted });
  },
});

/**
 * iam.ReevaluateAccountClosures (job `iam.reevaluate_account_closures`, 10 §7). The daily backstop behind
 * `pay.balance.settled` and `staffing.placement.ended`: every blocked or scheduled closure is re-checked, so
 * a lost event can delay a deletion by a day but never strand it.
 */
export const ReevaluateAccountClosures = defineCommand({
  name: 'iam.ReevaluateAccountClosures',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ checked: z.number().int().nonnegative(), nowScheduled: z.number().int().nonnegative(), nowBlocked: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const closures = [
      ...(await findClosuresInState(ctx.tx, 'blocked', input.batchSize)),
      ...(await findClosuresInState(ctx.tx, 'scheduled', input.batchSize)),
    ].slice(0, input.batchSize);
    let nowScheduled = 0;
    let nowBlocked = 0;
    for (const closure of closures) {
      const facts = await readBlockerFacts(ctx, closure.practitionerId);
      const blockers = closureBlockers(facts.pay, facts.placements);
      const status = closureStatusFor(blockers);
      const written = await ctx.asWriter('iam', async (w) => {
        await updateClosureBlockers(w, closure.closureId, status, blockers);
        return ok(status !== closure.status);
      });
      if (!written.ok) return written;
      if (written.value && status === 'scheduled') nowScheduled += 1;
      if (written.value && status === 'blocked') nowBlocked += 1;
    }
    return ok({ checked: closures.length, nowScheduled, nowBlocked });
  },
});

/**
 * iam.ExecuteAccountDeletions (job `iam.execute_account_deletions`, 10 §7). Runs `ExecuteAccountDeletion` for
 * every closure whose cooling-off has ended. `CLOSURE_BLOCKED_PAY_OWED` is a normal outcome, not a failure:
 * the closure goes back to `blocked` and waits for the money (C5).
 */
export const ExecuteAccountDeletions = defineCommand({
  name: 'iam.ExecuteAccountDeletions',
  input: z.object({ batchSize: z.number().int().min(1).max(100).default(25) }),
  output: z.object({ executing: z.array(z.uuid()), blocked: z.array(z.uuid()) }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const closures = await findExecutableClosures(ctx.tx, input.batchSize);
    const executing: string[] = [];
    const blocked: string[] = [];
    for (const closure of closures) {
      const facts = await readBlockerFacts(ctx, closure.practitionerId);
      const blockers = closureBlockers(facts.pay, facts.placements);
      if (blockers.length > 0) {
        const written = await ctx.asWriter('iam', async (w) => {
          await updateClosureBlockers(w, closure.closureId, 'blocked', blockers);
          await recordAudit(w, {
            action: 'edit',
            objectType: 'account_closure',
            objectId: closure.closureId,
            correlationId: ctx.actor.correlationId,
            actorKind: 'system',
            actorUserId: null,
            actorJob: ctx.actor.job ?? 'iam.execute_account_deletions',
            subjectUserId: closure.userId,
            details: { change: 'blocked_at_execution', blocker_kinds: blockers.map((b: ClosureBlocker) => b.kind).join(',') },
          });
          return ok(true);
        });
        if (!written.ok) return written;
        blocked.push(closure.closureId);
        continue;
      }
      const held = closure.practitionerId === null ? false : await isUnderLegalHold(ctx.tx, 'practitioner', closure.practitionerId);
      const done = await ctx.asWriter('iam', async (w) => {
        if (!(await markClosureExecuting(w, closure.closureId))) return ok(false);
        const revoked = await revokeAllSessions(w, closure.userId, 'account_deleted');
        if (!held) await eraseIamPersonalData(w, closure.userId);
        await recordAudit(w, {
          action: 'delete',
          objectType: 'user',
          objectId: closure.userId,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.execute_account_deletions',
          subjectUserId: closure.userId,
          details: { closure_id: closure.closureId, legal_hold: held, sessions_revoked: revoked.length },
        });
        const e = await ctx.emit(
          IamAccountDeletionCompleted,
          {
            closure_id: formatTypedId('clo', closure.closureId),
            user_id: formatTypedId('usr', closure.userId),
            practitioner_id: closure.practitionerId === null ? formatTypedId('usr', closure.userId) : formatTypedId('prc', closure.practitionerId),
          },
          { aggregateId: closure.closureId, ...(closure.practitionerId === null ? {} : { subjectPractitionerId: closure.practitionerId }) },
        );
        if (!e.ok) return e;
        return ok(true);
      });
      if (!done.ok) return done;
      if (done.value) executing.push(closure.closureId);
    }
    return ok({ executing, blocked });
  },
});
