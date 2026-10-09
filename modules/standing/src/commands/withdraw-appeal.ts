/**
 * `standing.WithdrawAppeal` (18 §3.3): a practitioner withdraws their own request before it is decided; the clock
 * stops (`withdrawn`). Default reviews cannot be withdrawn by the practitioner. If the account review's response
 * window has passed, a default review opens in its place so a decision still follows (§3.3).
 */
import { StandingAppealWithdrawn } from '@pantheons/contracts/standing';
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isLate } from '../domain/appeals';
import { STANDING_ERRORS } from '../domain/errors';
import { accountReview, appeal, newAppealRef, newUuid, recomputeStatus, setAppealStatus, stopClock } from '../infra/case-repo';
import { appealSla, createAppeal } from './appeal-core';
import { isPractitioner } from './authorize';
import { apl, uuidOf } from './shared';

export const WithdrawAppeal = defineCommand({
  name: 'standing.WithdrawAppeal',
  consequential: false,
  input: z.object({ appealId: z.string().min(1) }),
  output: z.object({ appealId: z.string(), defaultReviewRef: z.string().nullable() }),
  errors: ['STANDING.DEFAULT_REVIEW_NOT_WITHDRAWABLE'],
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    if (!a || a.practitioner_id !== ctx.actor.practitionerId) return fail(STANDING_ERRORS.notFound);
    if (a.origin === 'default_review') return fail(STANDING_ERRORS.defaultReviewNotWithdrawable);
    if (!['submitted', 'assigned', 'escalated'].includes(a.status)) return fail(STANDING_ERRORS.alreadyDecided);
    const review = a.account_review_id ? await accountReview(ctx.tx, a.account_review_id) : null;
    const fallback = review !== null && isLate(Date.parse(ctx.now), review.respond_by_at);
    const sla = fallback ? await appealSla(ctx) : null;
    if (sla && !sla.ok) return sla;
    return ctx.asWriter('standing', async (w) => {
      await setAppealStatus(w, a.id, ['submitted', 'assigned', 'escalated'], 'withdrawn', { withdrawnBy: 'practitioner' });
      await stopClock(w, a.sla_clock_id, 'withdrawn', 'practitioner', ctx.actor.userId, ctx.actor.correlationId);
      const emitted = await ctx.emit(StandingAppealWithdrawn, { appeal_id: apl(a.id), by: 'practitioner' }, { aggregateId: a.id, subjectPractitionerId: a.practitioner_id });
      if (!emitted.ok) return emitted;
      let defaultRef: string | null = null;
      if (review && fallback && sla?.ok) {
        const created = await createAppeal(ctx, w, {
          id: await newUuid(w), ref: await newAppealRef(w, review.ref, 1), practitionerId: review.practitioner_id, subjectType: 'account_review',
          subjectId: review.id, accountReviewId: review.id, originalDrId: review.opened_dr_id, reviewLevel: 1, parentAppealId: null, origin: 'default_review',
          statementSha256: null, hasNewEvidence: false, isLate: false, lateReasonSha256: null, wantsCall: false, fieldId: null, requiresFieldQualification: false,
          exclusionFacts: ctx.actor.userId ? [{ userId: ctx.actor.userId, rule: 'is_subject' }] : [],
        }, sla.value);
        if (!created.ok) return created;
        defaultRef = created.value.ref;
      }
      await recomputeStatus(w, a.practitioner_id);
      return ok({ appealId: apl(a.id), defaultReviewRef: defaultRef });
    });
  },
});
