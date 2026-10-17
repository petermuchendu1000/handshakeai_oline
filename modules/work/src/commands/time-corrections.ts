/**
 * work.RequestTimeCorrection, work.WithdrawTimeCorrection, work.DecideTimeCorrection (15 §3.7, §4.9; E-31, W-06,
 * A-07). The practitioner corrects the time on one submission with a reason; small or downward changes are accepted
 * at once, larger upward ones wait for the delivery lead, whose accept or reject is a Decision Record
 * (`TIME-CORR/accept`, `TIME-CORR/reject`). Staff never lower a practitioner's time (C5); staff edits are never
 * invisible (the E-31 audit drawer shows each one with its reason and DR).
 */
import { defineCommand, fail, ok, toUuid } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { WORK_ERRORS } from '../domain/errors';
import { addBusinessDays, classifyCorrection, correctionWindowOpen, REASON_MAX_CHARS, REASON_MIN_CHARS } from '../domain/time-corrections';
import { WorkTimeCorrectionDecided, WorkTimeCorrectionRequested } from '../events';
import { findSubmission } from '../infra/briefs';
import { readNumbers } from '../infra/parameters';
import { decideCorrection, findCorrection, insertCorrection, pendingCorrectionOf } from '../infra/records';
import { findSession } from '../infra/sessions';
import { failNotFound, failTransition, isPractitioner, isStaffWith, practitionerIdOf, typed } from './_shared';

export const RequestTimeCorrection = defineCommand({
  name: 'work.RequestTimeCorrection',
  input: z.object({
    submissionId: z.uuid(),
    requestedSeconds: z.number().int().positive().max(86_400),
    reason: z.string().trim().min(REASON_MIN_CHARS).max(REASON_MAX_CHARS),
  }),
  output: z.object({ correctionId: z.uuid(), status: z.enum(['auto_accepted', 'pending']), reviewDueAt: z.string().nullable(), deltaSeconds: z.number().int() }),
  consequential: false,
  errors: [WORK_ERRORS.editWindowClosed.code, WORK_ERRORS.correctionPending.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const pid = practitionerIdOf(ctx);
    const submission = await findSubmission(ctx.tx, input.submissionId);
    if (!submission || submission.practitionerId !== pid) return failNotFound();
    const session = await findSession(ctx.tx, submission.workSessionId);
    if (!session) return failNotFound();
    if (!correctionWindowOpen(session.payCycleCutoffAt, ctx.now)) return fail(WORK_ERRORS.editWindowClosed);
    const p = await readNumbers(ctx, ['work.time_correction_review_threshold_bps', 'work.time_correction_review_business_days']);
    if (!p.ok) return p;
    return ctx.asWriter('work', async (w) => {
      if (await pendingCorrectionOf(w, session.id)) return fail(WORK_ERRORS.correctionPending);
      const logged = session.loggedSeconds + session.addedSeconds + session.outageCreditSeconds;
      const status = classifyCorrection(logged, input.requestedSeconds, p.value['work.time_correction_review_threshold_bps']);
      const reviewDueAt = status === 'pending' ? addBusinessDays(ctx.now, p.value['work.time_correction_review_business_days']) : null;
      const c = await insertCorrection(w, {
        labOrgId: session.labOrgId,
        sessionId: session.id,
        submissionId: submission.id,
        briefId: submission.briefId,
        practitionerId: pid,
        loggedSeconds: logged,
        requestedSeconds: input.requestedSeconds,
        reason: input.reason,
        thresholdBps: p.value['work.time_correction_review_threshold_bps'],
        status,
        reviewDueAt,
        cycleCutoffAt: session.payCycleCutoffAt,
      });
      const meta = { aggregateId: c.id, tenantId: c.labOrgId, subjectPractitionerId: pid };
      // Both carry the signed delta. It is only ever positive on the `pending` branch — `classifyCorrection`
      // auto-accepts every `delta <= 0` — which is why this used to clamp it to zero to satisfy a contract that
      // typed `delta_seconds` non-negative. The contract now types it signed (C5 lets a practitioner lower their
      // own time), so the clamp is gone rather than left to imply a case that cannot reach here.
      const emitted =
        status === 'auto_accepted'
          ? await ctx.emit(WorkTimeCorrectionDecided, { correction_id: typed.correction(c.id), session_id: typed.session(session.id), submission_id: typed.submission(submission.id), outcome: 'auto_accepted', delta_seconds: c.deltaSeconds }, meta)
          : await ctx.emit(WorkTimeCorrectionRequested, { correction_id: typed.correction(c.id), session_id: typed.session(session.id), delta_seconds: c.deltaSeconds, review_due_at: reviewDueAt as string }, meta);
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'create', objectType: 'time_correction', objectId: c.id, labOrgId: c.labOrgId, subjectPractitionerId: pid, details: { status, delta_seconds: c.deltaSeconds } });
      return ok({ correctionId: c.id, status, reviewDueAt, deltaSeconds: c.deltaSeconds });
    });
  },
});

export const WithdrawTimeCorrection = defineCommand({
  name: 'work.WithdrawTimeCorrection',
  input: z.object({ correctionId: z.uuid() }),
  output: z.object({ correctionId: z.uuid(), status: z.literal('withdrawn') }),
  consequential: false,
  errors: [WORK_ERRORS.invalidTransition.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const c = await findCorrection(ctx.tx, input.correctionId);
    if (!c || c.practitionerId !== practitionerIdOf(ctx)) return failNotFound();
    if (c.status !== 'pending') return failTransition(c.status, 'withdrawn');
    return ctx.asWriter('work', async (w) => {
      const done = await decideCorrection(w, c.id, { status: 'withdrawn', decidedBy: null, decisionReason: null, decisionRecordId: null });
      if (!done) return failTransition(c.status, 'withdrawn');
      await ctx.recordAudit({ action: 'edit', objectType: 'time_correction', objectId: c.id, labOrgId: c.labOrgId, details: { status: 'withdrawn' } });
      return ok({ correctionId: c.id, status: 'withdrawn' as const });
    });
  },
});

export const DecideTimeCorrection = defineCommand({
  name: 'work.DecideTimeCorrection',
  /**
   * `reasonCode` follows the outcome, as the action does.
   *
   * It defaulted to the single literal `'TIME-CORR-REVIEWED'`, which `standing.record_decision` splits on '/'
   * into the family `TIME-CORR-REVIEWED` and the empty code — nothing matches, so every decision failed
   * `STANDING.REASON_CODE_NOT_CURRENT` and no correction could be accepted or rejected at all. The taxonomy
   * could not hold that string either: `ck_reason_codes__code` is `^[a-z][a-z0-9_]{1,63}$`. It also said nothing
   * about which way the decision went, so a reason and its action could disagree. Omitting the field now takes
   * the code of whichever action the outcome selects, and a caller that supplies one must supply a TIME-CORR code
   * (`20261016170200` seeds `accept` and `reject`).
   */
  input: z.object({ correctionId: z.uuid(), outcome: z.enum(['accept', 'reject']), reason: z.string().trim().min(1).max(1000), reasonCode: z.string().regex(/^TIME-CORR\/[a-z][a-z0-9_]{1,63}$/).optional() }),
  output: z.object({ correctionId: z.uuid(), status: z.enum(['accepted', 'rejected']), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'TIME-CORR',
  errors: [WORK_ERRORS.conflictOfInterest.code, WORK_ERRORS.reasonRequired.code, WORK_ERRORS.invalidTransition.code],
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    // Scoped by the grant: the staff policy (time_corrections:decide) decides whether the row is visible at all.
    const c = await findCorrection(ctx.tx, input.correctionId);
    if (!c) return failNotFound();
    if (c.status !== 'pending') return failTransition(c.status, input.outcome === 'accept' ? 'accepted' : 'rejected');
    // D-55 self-exclusion: the decider is not the practitioner whose time it is.
    const self = await sqlOf(ctx.tx)<{ pid: string | null }[]>`select app.practitioner_id_for_user(${ctx.actor.userId as string}::uuid) as pid`;
    if (self[0]?.pid === c.practitionerId) return fail(WORK_ERRORS.conflictOfInterest);
    const status = input.outcome === 'accept' ? ('accepted' as const) : ('rejected' as const);
    return ctx.asWriter('work', async (w) => {
      const dr = await ctx.recordDecision({
        action: input.outcome === 'accept' ? 'TIME-CORR/accept' : 'TIME-CORR/reject',
        reasonCode: input.reasonCode ?? (input.outcome === 'accept' ? 'TIME-CORR/accept' : 'TIME-CORR/reject'),
        reasoning: input.reason,
        subject: { type: 'time_correction', id: c.id },
        subjectPractitionerId: c.practitionerId,
        ...(c.labOrgId ? { labOrgId: c.labOrgId } : {}),
        commitments: ['C1', 'C5'],
        facts: { logged_seconds: c.loggedSeconds, requested_seconds: c.requestedSeconds, delta_seconds: c.deltaSeconds },
      });
      if (!dr.ok) return dr;
      const done = await decideCorrection(w, c.id, { status, decidedBy: ctx.actor.userId, decisionReason: input.reason, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      if (!done) return failTransition(c.status, status);
      const emitted = await ctx.emit(
        WorkTimeCorrectionDecided,
        { correction_id: typed.correction(c.id), session_id: typed.session(c.sessionId), submission_id: typed.submission(c.submissionId), outcome: status, delta_seconds: c.deltaSeconds, decision_record_id: dr.value.decisionRecordId },
        { aggregateId: c.id, tenantId: c.labOrgId, subjectPractitionerId: c.practitionerId, actorRole: 'delivery_lead' },
      );
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'time_correction', objectId: c.id, labOrgId: c.labOrgId, subjectPractitionerId: c.practitionerId, decisionRecordId: dr.value.decisionRecordId, clientVisibility: 'none', details: { status } });
      return ok({ correctionId: c.id, status, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});
