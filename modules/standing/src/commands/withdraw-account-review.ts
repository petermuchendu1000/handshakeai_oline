/**
 * `standing.WithdrawAccountReview` (18 §3.1; A-22 via 25): the origin team's lead (`account_reviews:decide`, e.g.
 * `ts_lead`), or the system on `ops.case.closed` in the practitioner's favour (authorised by 25's closing DR),
 * withdraws a review. DR `REVIEW/withdraw`; every active restriction lifted (each its own DR); an open appeal is
 * withdrawn by the origin team and its clock stopped; linked holds are released by 17 from the decided event (their
 * ids are in the DR facts); status recomputed; S-28.5 follows `standing.account_review.decided` (outcome `withdrawn`).
 */
import { RenderPractitionerNotice } from '@pantheons/contracts/comms';
import { StandingAccountReviewDecided, StandingAppealWithdrawn } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, isSystem, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { createCaseKernel } from '../infra/case-kernel';
import { accountReview, appealsOfSubject, appendStandingEvent, recomputeStatus, restrictionsOfReview, setAppealStatus, setReviewStatus, stopClock } from '../infra/case-repo';
import { staffCan } from '../infra/staff-repo';
import { isSignedIn } from './authorize';
import { apl, arv, dcr, NIL_UUID, reviewRoute, uuidOf } from './shared';

export const ON_CASE_CLOSED = 'standing.on_case_closed';

export const WithdrawAccountReview = defineCommand({
  name: 'standing.WithdrawAccountReview',
  consequential: true,
  reasonFamily: 'REVIEW',
  input: z.object({ accountReviewId: z.string().min(1), reasonCode: z.string().regex(/^REVIEW\/[a-z_]+$/).default('REVIEW/withdrawn_in_favour'), reasoning: z.string().min(1), authorisedByDrId: z.string().optional(), commandExecutionId: z.uuid() }),
  output: z.object({ accountReviewId: z.string(), decisionRecordId: z.string(), liftedRestrictions: z.number().int() }),
  errors: ['STANDING.NOT_ORIGIN_TEAM', 'STANDING.ALREADY_DECIDED'],
  authorize: (actor) => isSystem(actor, ON_CASE_CLOSED) || (isSignedIn(actor) && hasStaffRole(actor, 'ts_lead')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.accountReviewId);
    const review = id ? await accountReview(ctx.tx, id) : null;
    if (!review) return fail(STANDING_ERRORS.notFound);
    if (['decided', 'withdrawn', 'closed'].includes(review.status)) return fail(STANDING_ERRORS.alreadyDecided);
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'account_reviews:decide'))) return fail(STANDING_ERRORS.notOriginTeam);
    if (ctx.actor.kind === 'system' && !input.authorisedByDrId) return fail(STANDING_ERRORS.automatedActorNotAllowed);
    const dr = await ctx.recordDecision({
      action: 'REVIEW/withdraw', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'account_review', id: review.id },
      subjectPractitionerId: review.practitioner_id, case: { type: 'account_review', id: review.id }, commitments: ['C4', 'C5'],
      ...(input.authorisedByDrId ? { authorisedByDrId: input.authorisedByDrId } : {}),
      facts: { release_hold_ids: review.linked_hold_ids, outcome: 'withdrawn' }, commandExecutionId: input.commandExecutionId,
    });
    if (!dr.ok) return dr;
    const drUuid = toUuid(dr.value.decisionRecordId);
    // RESTRICT/lift notifies the practitioner (S-28.5); its snapshot is the withdrawal notice (22's published template).
    const rendered = await ctx.query(RenderPractitionerNotice, ctx.tx, {
      typeKey: 'standing.review_outcome', locale: ctx.actor.locale, timeZone: ctx.actor.timeZone,
      facts: { review_ref: review.ref, outcome: 'withdrawn', decided_on: ctx.now.slice(0, 10), reasoning: input.reasoning },
    });
    if (!rendered.ok) return fail({ code: 'STANDING.SNAPSHOT_UNAVAILABLE', category: 'dependency', details: { cause: rendered.error.code } });
    const liftSnapshot = { templateVersionId: rendered.value.templateVersionId, channel: 'page' as const, text: rendered.value.textBody, sha256: rendered.value.bodySha256 };
    return ctx.asWriter('standing', async (w) => {
      const kernel = createCaseKernel({ tx: w, actor: ctx.actor, module: 'standing', parameters: { getParameter: ctx.getParameter }, now: () => ctx.now });
      const active = (await restrictionsOfReview(w, review.id)).filter((r) => r.status === 'active');
      for (const [i, r] of active.entries()) {
        const lifted = await kernel.liftRestriction({ restrictionId: r.id, liftReason: 'withdrawn', reasonCode: r.reason_code, reasoning: `Lifted because account review ${review.ref} was withdrawn (${dr.value.ref}).`, authorisedByDrId: drUuid, snapshot: liftSnapshot, commandExecutionId: `${input.commandExecutionId.slice(0, 24)}${String(i).padStart(12, '0')}` });
        if (!lifted.ok) return lifted;
      }
      for (const a of (await appealsOfSubject(w, 'account_review', review.id)).filter((x) => ['submitted', 'assigned', 'escalated'].includes(x.status))) {
        await setAppealStatus(w, a.id, ['submitted', 'assigned', 'escalated'], 'withdrawn', { withdrawnBy: 'origin_team' });
        await stopClock(w, a.sla_clock_id, 'withdrawn', ctx.actor.kind === 'staff' ? 'staff' : 'system', ctx.actor.userId, ctx.actor.correlationId);
        const e = await ctx.emit(StandingAppealWithdrawn, { appeal_id: apl(a.id), by: 'origin_team' }, { aggregateId: a.id, subjectPractitionerId: a.practitioner_id });
        if (!e.ok) return e;
      }
      await setReviewStatus(w, review.id, ['open', 'in_review', 'responded'], 'withdrawn', { outcome: 'withdrawn', outcomeDrId: drUuid });
      await appendStandingEvent(w, { practitionerId: review.practitioner_id, eventType: 'account_review_withdrawn', subjectType: 'account_review', subjectId: review.id, drId: drUuid, linkRoute: reviewRoute(review.id), outcomeCode: 'withdrawn' });
      await recomputeStatus(w, review.practitioner_id);
      const e = await ctx.emit(StandingAccountReviewDecided, { account_review_id: arv(review.id), outcome: 'withdrawn', appeal_id: NIL_UUID, dr_id: dcr(drUuid), revises_dr_id: NIL_UUID, release_hold_ids: review.linked_hold_ids }, { aggregateId: review.id, subjectPractitionerId: review.practitioner_id });
      if (!e.ok) return e;
      return ok({ accountReviewId: arv(review.id), decisionRecordId: dr.value.decisionRecordId, liftedRestrictions: active.length });
    });
  },
});
