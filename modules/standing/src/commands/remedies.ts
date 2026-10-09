/**
 * Remedy follow-up by the appeals lead (18 §3.5; A-24): `RetryRemedy` (failed → ordered, re-emits
 * `standing.remedy.retry_requested`) and `MarkRemedyNotApplicable` (ordered → not_applicable when the target was
 * already remedied by another path, DR `REVIEW/remedy_not_applicable`).
 */
import { StandingRemedyRetryRequested } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { remedy, setRemedyStatus } from '../infra/case-repo';
import { isSignedIn } from './authorize';
import { rmd, uuidOf } from './shared';

export const RetryRemedy = defineCommand({
  name: 'standing.RetryRemedy',
  consequential: false,
  input: z.object({ remedyId: z.string().min(1), lockVersion: z.number().int().min(0) }),
  output: z.object({ remedyId: z.string(), status: z.literal('ordered') }),
  authorize: (actor) => isSignedIn(actor) && hasStaffRole(actor, 'appeals_lead'),
  handler: async (ctx, input) => {
    const id = uuidOf(input.remedyId);
    const r = id ? await remedy(ctx.tx, id) : null;
    if (!r) return fail(STANDING_ERRORS.notFound);
    if (r.status !== 'failed') return fail(STANDING_ERRORS.conflict);
    return ctx.asWriter('standing', async (w) => {
      if (!(await setRemedyStatus(w, r.id, 'failed', 'ordered', null, input.lockVersion))) return fail(STANDING_ERRORS.conflict);
      const e = await ctx.emit(StandingRemedyRetryRequested, { remedy_id: rmd(r.id), effect_type: r.effect_type, target: { type: r.target_ref_type, id: r.target_ref_id } }, { aggregateId: r.id });
      if (!e.ok) return e;
      return ok({ remedyId: rmd(r.id), status: 'ordered' as const });
    });
  },
});

export const MarkRemedyNotApplicable = defineCommand({
  name: 'standing.MarkRemedyNotApplicable',
  consequential: true,
  reasonFamily: 'REVIEW',
  input: z.object({ remedyId: z.string().min(1), lockVersion: z.number().int().min(0), reasoning: z.string().min(1), commandExecutionId: z.uuid() }),
  output: z.object({ remedyId: z.string(), decisionRecordId: z.string() }),
  authorize: (actor) => isSignedIn(actor) && hasStaffRole(actor, 'appeals_lead'),
  handler: async (ctx, input) => {
    const id = uuidOf(input.remedyId);
    const r = id ? await remedy(ctx.tx, id) : null;
    if (!r) return fail(STANDING_ERRORS.notFound);
    if (r.status !== 'ordered') return fail(STANDING_ERRORS.conflict);
    const dr = await ctx.recordDecision({
      action: 'REVIEW/remedy_not_applicable', reasonCode: 'REVIEW/remedy_already_fulfilled', reasoning: input.reasoning, subject: { type: 'other', id: r.id },
      commitments: ['C4'], facts: { effect_type: r.effect_type, target_ref_type: r.target_ref_type, target_ref_id: r.target_ref_id }, commandExecutionId: input.commandExecutionId,
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('standing', async (w) => {
      if (!(await setRemedyStatus(w, r.id, 'ordered', 'not_applicable', null, input.lockVersion))) return fail(STANDING_ERRORS.conflict);
      return ok({ remedyId: rmd(r.id), decisionRecordId: dr.value.decisionRecordId });
    });
  },
});
