/**
 * `standing.AcceptFinding` (18 §3.1, §10.2; E-41 "Accept the finding"): the acceptance is recorded as a statement and a
 * default review is opened at once, so an uninvolved person still decides; accepting never forfeits pay by itself
 * (35 R-107, R-097: held pay is decided with the review; only a fraud finding can stop it being paid).
 */
import { defineCommand, fail, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { accountReview, appealsOfSubject, insertMessage, newAppealRef, newUuid, setReviewStatus, storeText } from '../infra/case-repo';
import { appealSla, createAppeal } from './appeal-core';
import { isPractitioner } from './authorize';
import { locale, uuidOf } from './shared';

export const AcceptFinding = defineCommand({
  name: 'standing.AcceptFinding',
  consequential: false,
  input: z.object({ accountReviewId: z.string().min(1), confirmed: z.literal(true), statement: z.string().max(5000).optional(), idempotencyKey: z.uuid() }),
  output: z.object({ appealId: z.string(), ref: z.string(), decisionDueAt: z.string() }),
  errors: ['STANDING.ALREADY_IN_REVIEW', 'STANDING.SUBJECT_NOT_REVIEWABLE'],
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const id = uuidOf(input.accountReviewId);
    const review = id ? await accountReview(ctx.tx, id) : null;
    if (!review || review.practitioner_id !== ctx.actor.practitionerId || review.kind !== 'review') return fail(STANDING_ERRORS.subjectNotReviewable);
    if (review.status !== 'open' || (await appealsOfSubject(ctx.tx, 'account_review', review.id)).some((a) => a.status !== 'withdrawn')) return fail(STANDING_ERRORS.alreadyInReview);
    const sla = await appealSla(ctx);
    if (!sla.ok) return sla;
    return ctx.asWriter('standing', async (w) => {
      const body = input.statement?.trim() || 'I accept the finding.';
      const sha = await storeText(w, 'message_body', body, locale(ctx), review.practitioner_id);
      await insertMessage(w, { threadType: 'account_review', threadId: review.id, kind: 'acceptance_statement', authorKind: 'practitioner', authorUserId: ctx.actor.userId, visibility: 'practitioner_visible', bodySha256: sha });
      const created = await createAppeal(ctx, w, {
        id: await newUuid(w), ref: await newAppealRef(w, review.ref, 1), practitionerId: review.practitioner_id, subjectType: 'account_review', subjectId: review.id,
        accountReviewId: review.id, originalDrId: review.opened_dr_id, reviewLevel: 1, parentAppealId: null, origin: 'default_review', statementSha256: null,
        hasNewEvidence: false, isLate: false, lateReasonSha256: null, wantsCall: false, fieldId: null, requiresFieldQualification: false,
        exclusionFacts: ctx.actor.userId ? [{ userId: ctx.actor.userId, rule: 'is_subject' }] : [],
      }, sla.value);
      if (!created.ok) return created;
      await setReviewStatus(w, review.id, ['open'], 'in_review', { decidingAppealId: toUuid(created.value.appealId), acceptedFinding: true });
      return ok({ appealId: created.value.appealId, ref: created.value.ref, decisionDueAt: created.value.decisionDueAt });
    });
  },
});
