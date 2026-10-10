/**
 * RecordAiAnswer (24 §3.7, §4.3): the insert half of DraftAiAnswer. The LLM call runs in the flow before this
 * transaction (00 §10); here we only store the row with its status, sources and checks. The requester's instant
 * answer attaches to a ticket when they send (OpenTicket). RecordAiAnswerFeedback sets the feedback columns once.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { SUPPORT_ERRORS } from '../domain/errors';
import { AI_PROMPT_VERSION } from '../domain/ai-checks';
import { sha256Hex } from '../domain/hash';
import { SCRUB_RULE_VERSION } from '../domain/scrub';
import { insertAiAnswer, setAiFeedback, aiAnswerById } from '../infra/ai-repo';
import { newUuid } from '../infra/db';
import { routeByKey } from '../infra/tickets-repo';
import { isStaff, isSupportSystem, isSignedIn } from './authorize';

export const RecordAiAnswer = defineCommand({
  name: 'support.RecordAiAnswer',
  input: z.object({
    id: z.uuid(),
    purpose: z.enum(['requester_instant', 'staff_draft']),
    ticketId: z.uuid().nullable(),
    requesterUserId: z.uuid().nullable(),
    routeKey: z.string(),
    questionText: z.string().max(5000),
    answerText: z.string().max(6000).nullable(),
    sourceIds: z.array(z.uuid()).default([]),
    status: z.enum(['generated', 'no_confident_answer', 'blocked', 'failed']),
    blockReason: z.enum(['unsourced_number', 'banned_words', 'pii_in_output', 'policy']).nullable(),
    model: z.string(),
    inputTokens: z.number().int().nullable(),
    outputTokens: z.number().int().nullable(),
    latencyMs: z.number().int().nullable(),
  }),
  output: z.object({ aiAnswerId: z.uuid() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.aiNotAllowedForRoute.code],
  authorize: (actor) => isStaff(actor) || isSupportSystem(actor) || isSignedIn(actor),
  handler: async (ctx, input) => {
    const route = await routeByKey(ctx.tx, input.routeKey);
    if (route === null || !route.aiAnswerAllowed) return fail(SUPPORT_ERRORS.aiNotAllowedForRoute);
    return ctx.asWriter('support', async (w) => {
      await insertAiAnswer(w, {
        id: input.id, purpose: input.purpose, ticketId: input.ticketId, requesterUserId: input.requesterUserId, contactRouteId: route.id,
        questionText: input.questionText.length > 0 ? input.questionText : null, questionSha256: await sha256Hex(input.questionText),
        answerText: input.answerText, sourceIds: input.sourceIds, status: input.status, blockReason: input.blockReason, model: input.model,
        promptVersion: AI_PROMPT_VERSION, scrubRuleVersion: SCRUB_RULE_VERSION, inputTokens: input.inputTokens, outputTokens: input.outputTokens, latencyMs: input.latencyMs, recordedBy: ctx.actor.userId,
      });
      return ok({ aiAnswerId: input.id });
    });
  },
});

export const RecordAiAnswerFeedback = defineCommand({
  name: 'support.RecordAiAnswerFeedback',
  input: z.object({ aiAnswerId: z.uuid(), wasHelpful: z.boolean(), sentAnyway: z.boolean().optional() }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.alreadyRecorded.code],
  authorize: (actor) => isSignedIn(actor),
  handler: async (ctx, input) => {
    const a = await aiAnswerById(ctx.tx, input.aiAnswerId);
    if (a === null || a.requesterUserId !== ctx.actor.userId) return fail(SUPPORT_ERRORS.notFound);
    return ctx.asWriter('support', async (w) => ok({ recorded: await setAiFeedback(w, input.aiAnswerId, { wasHelpful: input.wasHelpful, ...(input.sentAnyway !== undefined ? { sentAnyway: input.sentAnyway } : {}) }) }));
  },
});

export { newUuid };
