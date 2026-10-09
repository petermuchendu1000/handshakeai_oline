/**
 * `standing.RecordOutcomeFeedback` (18 §2.2 outcome_feedback; E-43 "Was this explained clearly?" 1–5 and a comment).
 * Feeds reasoning quality, never the decision. One per decision.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { appeal, decisionOf, insertFeedback, storeText } from '../infra/case-repo';
import { isPractitioner } from './authorize';
import { locale, uuidOf } from './shared';

export const RecordOutcomeFeedback = defineCommand({
  name: 'standing.RecordOutcomeFeedback',
  consequential: false,
  input: z.object({ appealId: z.string().min(1), clarityScore: z.number().int().min(1).max(5), comment: z.string().max(2000).optional() }),
  output: z.object({ recorded: z.literal(true) }),
  errors: ['STANDING.FEEDBACK_EXISTS'],
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    const d = a ? await decisionOf(ctx.tx, a.id) : null;
    if (!a || !d || d.status !== 'published' || a.practitioner_id !== ctx.actor.practitionerId) return fail(STANDING_ERRORS.notFound);
    const comment = input.comment?.trim() ? await ctx.asWriter('standing', (w) => storeText(w, 'feedback_comment', input.comment as string, locale(ctx), a.practitioner_id)) : null;
    // Self-service insert as the practitioner (policy outcome_feedback__insert__owner; trigger checks ownership).
    const inserted = await insertFeedback(ctx.tx, { decisionId: d.id, practitionerId: a.practitioner_id, score: input.clarityScore, commentSha256: comment });
    if (!inserted) return fail(STANDING_ERRORS.feedbackExists);
    return ok({ recorded: true as const });
  },
});
