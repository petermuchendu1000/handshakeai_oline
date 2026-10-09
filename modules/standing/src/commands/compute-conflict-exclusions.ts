/**
 * `standing.ComputeConflictExclusions` (18 §4.4; 35 R-085): an 18 command, not kernel. Exclusions only grow (the
 * effective set is the union). Rules from this schema are computed in SQL; 10's facts are read through its queries
 * and the command fails closed (`dependency`) when they are unavailable.
 */
import { defineCommand, fail, hasStaffRole, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { appeal, computeExclusions } from '../infra/case-repo';
import { isSignedIn } from './authorize';
import { upstreamFacts } from './conflict-facts';
import { uuidOf } from './shared';

export const COMPUTE_EXCLUSIONS_JOB = 'standing.compute_conflict_exclusions';

export const ComputeConflictExclusions = defineCommand({
  name: 'standing.ComputeConflictExclusions',
  consequential: false,
  input: z.object({ caseType: z.enum(['account_review', 'appeal']), caseId: z.string().min(1), reviewerUserId: z.uuid().optional() }),
  output: z.object({ added: z.number().int() }),
  authorize: (actor) => isSystem(actor, COMPUTE_EXCLUSIONS_JOB) || (isSignedIn(actor) && hasStaffRole(actor, 'appeals_lead')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.caseId);
    if (!id) return fail(STANDING_ERRORS.notFound);
    let facts: { userId: string; rule: string; sourceRefType?: string; sourceRefId?: string }[] = [];
    if (input.caseType === 'appeal') {
      const a = await appeal(ctx.tx, id);
      if (!a) return fail(STANDING_ERRORS.notFound);
      if (input.reviewerUserId) {
        const up = await upstreamFacts(ctx, { practitionerId: a.practitioner_id, originalDrId: a.original_dr_id, reviewerUserId: input.reviewerUserId });
        if (!up.ok) return up;
        facts = up.value;
      }
    }
    const added = await ctx.asWriter('standing', (w) => computeExclusions(w, input.caseType, id, facts, 'standing.compute_conflict_exclusions'));
    return ok({ added });
  },
});
