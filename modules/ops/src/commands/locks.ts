/**
 * Protective locks (25 §3.5, §4.5; C4, C5; OTS-7). Applied by a person only (the practitioner themself, or T&S staff
 * on a `takeover_suspected` signal), with the notify and review clocks started in the same transaction; reviewed by
 * someone other than the applier; released when the recovery steps are met.
 *
 * Integration round 4 ruling (docs/architecture/_integration_notes.md): a lock never creates a restriction, never
 * changes Standing and never withholds pay owed. Nothing in this file (or any ops path) calls ImposeRestriction for a
 * lock; 18's `protective` restriction kind stays reserved and unused. 10, 15, 17 and 22 react to the lock events.
 */
import { OpsProtectiveLockApplied, OpsProtectiveLockReleased, OpsProtectiveLockReviewed } from '@pantheons/contracts/ops';
import { defineCommand, formatTypedId, ok, toUuid, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { mayApplyLock, RECOVERY_REQUIREMENTS, unmetRequirements } from '../domain/locks';
import { OPS_REASON } from '../domain/reason-codes';
import * as cases from '../infra/cases-repo';
import { practitionerFacts } from '../infra/db';
import { startOpsClock, stopOpsClock } from '../infra/kernel';
import * as signals from '../infra/signals-repo';
import { callUpstream, GetRecoveryStatus } from '../infra/upstream';
import * as repo from '../infra/welfare-repo';
import { audit, errorsOf, isPractitioner, isStaffWith, isSystemFor, ofail } from './support';

const uuid = z.uuid();

export const ApplyProtectiveLock = defineCommand({
  name: 'ops.ApplyProtectiveLock',
  consequential: true,
  reasonFamily: 'PROTECT',
  commitments: ['C4'],
  input: z.object({
    practitionerId: uuid,
    trigger: z.enum(['self_report', 'staff_confirmed_takeover']),
    signalId: uuid.optional(),
    reasoning: z.string().trim().min(40).max(4000).optional(),
  }),
  output: z.object({ lockId: uuid, notifyClockId: uuid, reviewClockId: uuid, decisionRecordId: z.string() }),
  errors: errorsOf('lockAlreadyOpen', 'automatedLockForbidden', 'forbidden', 'parameterNotSet'),
  // A system actor never reaches the handler (OTS-2, `ops.c4.no_automated_lock`); the database refuses it again.
  authorize: (actor) => isPractitioner(actor) || isStaffWith(actor, ['ts_investigator', 'ts_lead']),
  handler: async (ctx, input) => {
    const may = mayApplyLock(ctx.actor, input.trigger, ctx.actor.practitionerId ?? null, input.practitionerId);
    if (!may.ok) return ofail(may.error);
    if (input.trigger === 'staff_confirmed_takeover') {
      if (!input.signalId) return ofail('validation', { field: 'signalId' });
      const s = await signals.findSignal(ctx.tx, input.signalId);
      if (!s || s.signalType !== 'takeover_suspected' || s.subjectPractitionerId !== input.practitionerId) return ofail('validation', { field: 'signalId' });
      const subject = await practitionerFacts(ctx.tx, input.practitionerId);
      if (subject.userId === ctx.actor.userId) return ofail('actorExcluded');
    }
    if (await repo.openLockOf(ctx.tx, input.practitionerId)) return ofail('lockAlreadyOpen');
    const lockId = await cases.newId(ctx.tx);
    const reasoning = input.reasoning ?? (input.trigger === 'self_report' ? 'The practitioner reported that recent activity on the account was not theirs and asked for it to be protected.' : '');
    if (reasoning.length < 40) return ofail('validation', { field: 'reasoning' });
    return ctx.asWriter('ops', async (w) => {
      const dr = await ctx.recordDecision({
        action: 'PROTECT/lock', reasonCode: input.trigger === 'self_report' ? OPS_REASON.lockSelfReport : OPS_REASON.lockConfirmedTakeover, reasoning,
        subject: { type: 'protective_lock', id: lockId }, subjectPractitionerId: input.practitionerId, commitments: ['C4'], facts: { trigger: input.trigger },
      });
      if (!dr.ok) return dr;
      const drUuid = toUuid(dr.value.decisionRecordId);
      const notify = await startOpsClock(w, { clockCode: 'SLA-LOCK-NOTIFY', subjectType: 'protective_lock', subjectId: lockId, practitionerId: input.practitionerId, labOrgId: null, decisionRecordId: drUuid, actor: ctx.actor, now: ctx.now });
      if (!notify.ok) return notify;
      const review = await startOpsClock(w, { clockCode: 'SLA-LOCK-REVIEW', subjectType: 'protective_lock', subjectId: lockId, practitionerId: input.practitionerId, labOrgId: null, decisionRecordId: drUuid, actor: ctx.actor, now: ctx.now });
      if (!review.ok) return review;
      const ins = await repo.insertLock(w, { id: lockId, practitionerId: input.practitionerId, trigger: input.trigger, signalId: input.signalId ?? null, appliedBy: ctx.actor.userId as string, appliedDrId: drUuid, notifyClockId: notify.value.clockId, reviewClockId: review.value.clockId });
      if (!ins.ok) return ins.error.code === 'OPS.CONFLICT' ? ofail('lockAlreadyOpen') : ins;
      const e = await ctx.emit(OpsProtectiveLockApplied, { lock_id: formatTypedId('plk', lockId), trigger: input.trigger, decision_record_id: dr.value.decisionRecordId }, { aggregateId: lockId, subjectPractitionerId: input.practitionerId });
      if (!e.ok) return e;
      return ok({ lockId, notifyClockId: notify.value.clockId, reviewClockId: review.value.clockId, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});

export const ReviewProtectiveLock = defineCommand({
  name: 'ops.ReviewProtectiveLock',
  consequential: true,
  reasonFamily: 'PROTECT',
  commitments: ['C4'],
  input: z.object({
    lockId: uuid,
    outcome: z.enum(['takeover_confirmed', 'no_takeover']),
    recoveryRequirements: z.array(z.enum(RECOVERY_REQUIREMENTS)).max(3).default([]),
    reasoning: z.string().trim().min(40).max(4000),
  }),
  output: z.object({ lockId: uuid, status: z.enum(['confirmed', 'released']), decisionRecordId: z.string() }),
  errors: errorsOf('reviewerMustDiffer', 'conflict', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead']),
  handler: async (ctx, input) => {
    const l = await repo.findLock(ctx.tx, input.lockId);
    if (!l) return ofail('notFound');
    if (l.status !== 'active') return ofail('conflict', { status: l.status });
    if (l.appliedBy === ctx.actor.userId) return ofail('reviewerMustDiffer');
    const subject = await practitionerFacts(ctx.tx, l.practitionerId);
    if (subject.userId === ctx.actor.userId) return ofail('actorExcluded');
    const to = input.outcome === 'takeover_confirmed' ? 'confirmed' : 'released';
    const requirements = to === 'confirmed' ? (input.recoveryRequirements.length > 0 ? input.recoveryRequirements : [...RECOVERY_REQUIREMENTS]) : [];
    return ctx.asWriter('ops', async (w) => {
      const dr = await ctx.recordDecision({
        action: 'PROTECT/review', reasonCode: input.outcome === 'takeover_confirmed' ? OPS_REASON.lockReviewConfirmed : OPS_REASON.lockReviewNoTakeover, reasoning: input.reasoning,
        subject: { type: 'protective_lock', id: l.id }, subjectPractitionerId: l.practitionerId, commitments: ['C4'], facts: { outcome: input.outcome, recovery_requirements: requirements },
      });
      if (!dr.ok) return dr;
      const u = await repo.updateLock(w, l.id, 'active', {
        status: to, reviewed_by: ctx.actor.userId, reviewed_at: ctx.now, review_outcome: input.outcome, review_dr_id: toUuid(dr.value.decisionRecordId),
        recovery_requirements: requirements, ...(to === 'released' ? { released_at: ctx.now } : {}),
      });
      if (!u.ok) return u;
      if (u.value.length === 0) return ofail('conflict');
      const stopped = await stopOpsClock(w, l.reviewClockId, 'reviewed', ctx.actor);
      if (!stopped.ok) return stopped;
      const e = await ctx.emit(OpsProtectiveLockReviewed, { lock_id: formatTypedId('plk', l.id), outcome: input.outcome, recovery_requirements: requirements }, { aggregateId: l.id, subjectPractitionerId: l.practitionerId });
      if (!e.ok) return e;
      if (to === 'released') {
        const r = await ctx.emit(OpsProtectiveLockReleased, { lock_id: formatTypedId('plk', l.id) }, { aggregateId: l.id, subjectPractitionerId: l.practitionerId });
        if (!r.ok) return r;
      }
      return ok({ lockId: l.id, status: to, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});

export const ReleaseProtectiveLock = defineCommand({
  name: 'ops.ReleaseProtectiveLock',
  consequential: true,
  reasonFamily: 'PROTECT',
  commitments: ['C4'],
  input: z.object({ lockId: uuid, reasoning: z.string().trim().min(40).max(4000).optional() }),
  output: z.object({ lockId: uuid, decisionRecordId: z.string() }),
  errors: errorsOf('recoveryIncomplete', 'conflict', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['ts_lead']) || isSystemFor(actor, ['ops.on_recovery_completed']),
  handler: async (ctx, input) => releaseLock(ctx, input.lockId, input.reasoning),
});

async function releaseLock(ctx: CommandContext, lockId: string, reasoning: string | undefined): Promise<Result<{ lockId: string; decisionRecordId: string }>> {
  const l = await repo.findLock(ctx.tx, lockId);
  if (!l) return ofail('notFound');
  if (l.status !== 'confirmed') return ofail('conflict', { status: l.status });
  const status = await callUpstream(ctx.query, ctx.tx, GetRecoveryStatus, { practitionerId: l.practitionerId, since: l.appliedAt });
  // 10 answers `met` keyed by its own requirement names; ours are 18's (`iam.on_protective_lock_reviewed`
  // maps reset_mfa -> mfa_reenrol and reverify_identity -> reverify_contact_points on the way in, so the
  // same three facts come back under those names). `null` is "10 cannot confirm it", which `unmetRequirements`
  // reads as unmet (G8, C4): a lock is never released on a fact nobody checked.
  const met: Record<string, boolean | null> = status.available
    ? { reverify_identity: status.value.met.reverifyContactPoints, reset_mfa: status.value.met.mfaReenrol, confirm_payout_method: status.value.met.confirmPayoutMethod }
    : {};
  const unmet = unmetRequirements(l.recoveryRequirements, met);
  if (unmet.length > 0) return ofail('recoveryIncomplete', { unmet, source: status.available ? 'owners' : 'unavailable' });
  return ctx.asWriter('ops', async (w) => {
    const dr = await ctx.recordDecision({
      action: 'PROTECT/release', reasonCode: OPS_REASON.lockRecovered, reasoning: reasoning ?? 'Every recovery step set at review is complete, so the account protection is released.',
      subject: { type: 'protective_lock', id: l.id }, subjectPractitionerId: l.practitionerId, commitments: ['C4'],
    });
    if (!dr.ok) return dr;
    const u = await repo.updateLock(w, l.id, 'confirmed', { status: 'released', released_at: ctx.now, release_dr_id: toUuid(dr.value.decisionRecordId) });
    if (!u.ok) return u;
    if (u.value.length === 0) return ofail('conflict');
    const e = await ctx.emit(OpsProtectiveLockReleased, { lock_id: formatTypedId('plk', l.id) }, { aggregateId: l.id, subjectPractitionerId: l.practitionerId });
    if (!e.ok) return e;
    await audit(ctx, 'release', 'protective_lock', l.id);
    return ok({ lockId: l.id, decisionRecordId: dr.value.decisionRecordId });
  });
}

/** `comms.message.sent` with type `ops.protective_lock_applied` stops the lock's notify clock (35 R-043). */
export const RecordLockNotified = defineCommand({
  name: 'ops.RecordLockNotified',
  consequential: false,
  input: z.object({ lockId: uuid, messageId: uuid }),
  output: z.object({ lockId: uuid, stopped: z.boolean() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_message_sent']),
  handler: async (ctx, input) => {
    const l = await repo.findLock(ctx.tx, input.lockId);
    if (!l || l.notifiedMessageId !== null) return ok({ lockId: input.lockId, stopped: false });
    return ctx.asWriter('ops', async (w) => {
      const u = await repo.updateLock(w, l.id, l.status, { notified_message_id: input.messageId });
      if (!u.ok) return u;
      const s = await stopOpsClock(w, l.notifyClockId, 'notified', ctx.actor);
      if (!s.ok) return s;
      return ok({ lockId: l.id, stopped: s.value === 'met' || s.value === 'missed' });
    });
  },
});
