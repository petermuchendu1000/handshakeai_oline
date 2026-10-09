/**
 * `standing.SaveAppealDecisionDraft` (18 §3.4; A-25): the assigned reviewer's working copy: outcome, grounds,
 * reasoning, one finding per reason, next steps. Optimistic concurrency on `lockVersion` (`conflict` when stale).
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { OUTCOMES } from '../domain/appeals';
import { STANDING_ERRORS } from '../domain/errors';
import { appeal, decisionOf, replaceFindings, reviewReasons, storeText, upsertDecisionDraft } from '../infra/case-repo';
import { isSignedIn } from './authorize';
import { excludedUsers } from './conflict-facts';
import { locale, uuidOf } from './shared';

export const decisionDraftInput = z.object({
  appealId: z.string().min(1),
  outcome: z.enum(OUTCOMES).nullable().default(null),
  grounds: z.enum(['merits', 'process']).nullable().default(null),
  reasoning: z.string().max(20_000).nullable().default(null),
  nextSteps: z.string().max(5000).nullable().default(null),
  findings: z.array(z.object({ position: z.number().int().min(1).max(10), finding: z.enum(['upheld', 'not_upheld']), reasoning: z.string().max(20_000).nullable().default(null), redactionJustified: z.boolean().nullable().default(null) })).max(10).default([]),
  /** null for the first save. */
  lockVersion: z.number().int().min(0).nullable(),
});

export const SaveAppealDecisionDraft = defineCommand({
  name: 'standing.SaveAppealDecisionDraft',
  consequential: false,
  input: decisionDraftInput,
  output: z.object({ lockVersion: z.number().int() }),
  errors: ['STANDING.CONFLICT', 'STANDING.ACTOR_EXCLUDED_BY_CONFLICT'],
  authorize: (actor) => isSignedIn(actor) && actor.kind === 'staff',
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    if (!a) return fail(STANDING_ERRORS.notFound);
    if (a.status !== 'assigned' || a.assigned_reviewer_user_id !== ctx.actor.userId) return fail({ code: 'STANDING.NOT_ASSIGNED_REVIEWER', category: 'forbidden' });
    const reasons = a.account_review_id ? await reviewReasons(ctx.tx, a.account_review_id) : [];
    const byPos = new Map(reasons.map((r) => [r.position, r.id]));
    return ctx.asWriter('standing', async (w) => {
      if ((await excludedUsers(ctx, a.id, a.account_review_id)).includes(ctx.actor.userId as string)) return fail(STANDING_ERRORS.actorExcludedByConflict);
      const existing = await decisionOf(w, a.id);
      if (existing?.status === 'published') return fail(STANDING_ERRORS.decisionAlreadyPublished);
      const saved = await upsertDecisionDraft(w, { appealId: a.id, outcome: input.outcome, grounds: input.grounds, reasoningText: input.reasoning, lockVersion: existing ? input.lockVersion ?? -1 : null });
      if (!saved) return fail({ ...STANDING_ERRORS.conflict, details: { reason: 'decision_lock_version' } });
      await replaceFindings(w, saved.id, input.findings.map((f) => ({ reasonId: byPos.get(f.position) ?? null, position: f.position, finding: f.finding, reasoningText: f.reasoning, redactionJustified: f.redactionJustified })));
      if (input.nextSteps?.trim()) {
        const sha = await storeText(w, 'next_steps', input.nextSteps, locale(ctx), a.practitioner_id);
        await sqlOf(w)`update standing.appeal_decisions set next_steps_sha256 = ${sha} where id = ${saved.id} and status = 'draft'`;
      }
      const after = await decisionOf(w, a.id);
      return ok({ lockVersion: after?.lock_version ?? saved.lock_version });
    });
  },
});
