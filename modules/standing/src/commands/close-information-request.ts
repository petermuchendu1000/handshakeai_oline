/**
 * `standing.CloseInformationRequest` (18 §3.1 information-request kind; 35 R-109): the origin team confirms the
 * information and closes the request. DR `REVIEW/close_information_request`; outcome `information_confirmed`; no
 * restriction and no adverse finding ever came from this kind.
 */
import { StandingAccountReviewDecided } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { accountReview, recomputeStatus, setReviewStatus } from '../infra/case-repo';
import { isSignedIn } from './authorize';
import { arv, dcr, NIL_UUID, uuidOf } from './shared';

export const CloseInformationRequest = defineCommand({
  name: 'standing.CloseInformationRequest',
  consequential: true,
  reasonFamily: 'REVIEW',
  input: z.object({ accountReviewId: z.string().min(1), reasoning: z.string().min(1), commandExecutionId: z.uuid() }),
  output: z.object({ accountReviewId: z.string(), decisionRecordId: z.string() }),
  authorize: (actor) => isSignedIn(actor) && (hasStaffRole(actor, 'verification_officer') || hasStaffRole(actor, 'ts_investigator') || hasStaffRole(actor, 'ts_lead')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.accountReviewId);
    const review = id ? await accountReview(ctx.tx, id) : null;
    if (!review) return fail(STANDING_ERRORS.notFound);
    if (review.kind !== 'information_request' || !['open', 'responded'].includes(review.status)) return fail(STANDING_ERRORS.alreadyDecided);
    const dr = await ctx.recordDecision({
      action: 'REVIEW/close_information_request', reasonCode: 'REVIEW/information_confirmed', reasoning: input.reasoning,
      subject: { type: 'account_review', id: review.id }, subjectPractitionerId: review.practitioner_id, case: { type: 'account_review', id: review.id },
      commitments: ['C4'], commandExecutionId: input.commandExecutionId,
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('standing', async (w) => {
      await setReviewStatus(w, review.id, ['open', 'responded'], 'closed', { outcome: 'information_confirmed', outcomeDrId: toUuid(dr.value.decisionRecordId) });
      await recomputeStatus(w, review.practitioner_id);
      const e = await ctx.emit(StandingAccountReviewDecided, { account_review_id: arv(review.id), outcome: 'information_confirmed', appeal_id: NIL_UUID, dr_id: dcr(toUuid(dr.value.decisionRecordId)), revises_dr_id: NIL_UUID }, { aggregateId: review.id, subjectPractitionerId: review.practitioner_id });
      if (!e.ok) return e;
      return ok({ accountReviewId: arv(review.id), decisionRecordId: dr.value.decisionRecordId });
    });
  },
});
