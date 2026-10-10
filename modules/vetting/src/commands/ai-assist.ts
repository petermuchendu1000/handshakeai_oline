/**
 * AI-assist summaries (12 §5.1, §3.7, §4.8; A-03; C8). `GenerateAiAssistSummary` queues a summary (flag
 * `vetting.ai_assist`); the flow `flows/ai-summary.ts` claims it, builds the evidence bundle, calls the text model
 * outside any transaction and applies the result with `ApplyAiAssistSummary`, which drops every claim without an
 * evidence reference. Nothing here can decide: no command accepts a summary as an actor or as DR evidence.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { canTransitionAiSummary } from '../domain/ai-assist';
import { AssistClaimsV1 } from '../domain/schemas';
import { getApplication } from '../infra/applications-repo';
import { getAiSummary, insertAiSummary, latestAiSummary, supersedeAiSummaries, updateAiSummary } from '../infra/other-repos';
import { flagOn } from '../infra/parameters';
import { errorsOf, isStaffWith, staffCan, vfail, lockAiSummary } from './support';

export const GenerateAiAssistSummary = defineCommand({
  name: 'vetting.GenerateAiAssistSummary',
  input: z.object({ applicationId: z.uuid(), inputDigestSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().default(null) }),
  output: z.object({ summaryId: z.uuid(), status: z.string() }),
  consequential: false,
  errors: errorsOf('aiAssistDisabled', 'notFound'),
  authorize: (actor) => actor.kind === 'system' || isStaffWith(actor, ['vetting_reviewer']),
  handler: async (ctx, input) => {
    if (!(await flagOn(ctx.flags, 'vetting.ai_assist'))) return vfail('aiAssistDisabled');
    const app = await getApplication(ctx.tx, input.applicationId);
    if (!app) return vfail('notFound');
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx, 'ai_assist:read', app.fieldId))) return vfail('notFound');
    const latest = await latestAiSummary(ctx.tx, app.id);
    if (latest && (latest.status === 'queued' || latest.status === 'generating')) return ok({ summaryId: latest.id, status: latest.status });
    if (latest && latest.status === 'ready' && input.inputDigestSha256 !== null && latest.inputDigestSha256 === input.inputDigestSha256) return ok({ summaryId: latest.id, status: latest.status });
    return ctx.asWriter('vetting', async (w) => {
      await supersedeAiSummaries(w, app.id);
      const summaryId = await insertAiSummary(w, app.id, input.inputDigestSha256);
      return ok({ summaryId, status: 'queued' });
    });
  },
});

export const ApplyAiAssistSummary = defineCommand({
  name: 'vetting.ApplyAiAssistSummary',
  input: z.discriminatedUnion('phase', [
    z.object({ phase: z.literal('claim'), summaryId: z.uuid(), inputDigestSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
    z.object({ phase: z.literal('result'), summaryId: z.uuid(), model: z.string().min(1).max(100), promptVersion: z.string().min(1).max(100), claims: AssistClaimsV1, outcomeHint: z.enum(['admit', 'waitlist', 'decline', 'need_info']).nullable().default(null) }),
    z.object({ phase: z.literal('failed'), summaryId: z.uuid(), retry: z.boolean().default(false) }),
  ]),
  output: z.object({ summaryId: z.uuid(), status: z.string(), storedClaims: z.number().int() }),
  consequential: false,
  errors: errorsOf('aiOutputInvalid', 'invalidState', 'notFound'),
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const s = await lockAiSummary(ctx, input.summaryId);
    if (!s) return vfail('notFound');
    return ctx.asWriter('vetting', async (w) => {
      if (input.phase === 'claim') {
        if (!canTransitionAiSummary(s.status, 'generating')) return vfail('invalidState', { status: s.status });
        await updateAiSummary(w, s.id, { status: 'generating', inputDigest: input.inputDigestSha256 });
        return ok({ summaryId: s.id, status: 'generating', storedClaims: 0 });
      }
      if (input.phase === 'failed') {
        if (!canTransitionAiSummary(s.status, 'failed')) return vfail('invalidState', { status: s.status });
        await updateAiSummary(w, s.id, { status: input.retry ? 'queued' : 'failed' });
        return ok({ summaryId: s.id, status: input.retry ? 'queued' : 'failed', storedClaims: 0 });
      }
      if (s.status !== 'generating') return vfail('invalidState', { status: s.status });
      // Every stored claim cites evidence (12 §2.2); the flow filtered against the bundle, this is the last gate.
      const claims = input.claims.filter((c) => c.evidence_refs.length > 0);
      await updateAiSummary(w, s.id, { status: 'ready', model: input.model, promptVersion: input.promptVersion, claims, outcomeHint: input.outcomeHint, generatedAt: ctx.now });
      return ok({ summaryId: s.id, status: 'ready', storedClaims: claims.length });
    });
  },
});
