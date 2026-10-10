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
import { declaredConflictFacts, upstreamFacts } from './conflict-facts';
import { uuidOf } from './shared';

export const COMPUTE_EXCLUSIONS_JOB = 'standing.compute_conflict_exclusions';

export const ComputeConflictExclusions = defineCommand({
  name: 'standing.ComputeConflictExclusions',
  consequential: false,
  /**
   * `challenge` (16 §4.2) is computed from the facts 18 owns for it: the subject author's declared conflicts
   * (10's `ListDeclaredConflicts`) and the author themself. 16's own rules — the original Referee, the review chain,
   * adjudicators and referral partners — stay 16's and are merged there, because 18 holds none of them.
   */
  input: z.object({
    caseType: z.enum(['account_review', 'appeal', 'challenge']),
    caseId: z.string().min(1),
    reviewerUserId: z.uuid().optional(),
    /** Required for `challenge`: the author whose submission is challenged (the case subject). */
    subjectPractitionerId: z.uuid().optional(),
    /** Required for `challenge`: that author's user id, recorded under `is_subject`. */
    subjectUserId: z.uuid().optional(),
  }),
  output: z.object({ added: z.number().int() }),
  authorize: (actor) => isSystem(actor, COMPUTE_EXCLUSIONS_JOB) || (isSignedIn(actor) && hasStaffRole(actor, 'appeals_lead')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.caseId);
    if (!id) return fail(STANDING_ERRORS.notFound);
    let facts: { userId: string; rule: string; sourceRefType?: string; sourceRefId?: string }[] = [];
    if (input.caseType === 'challenge') {
      if (!input.subjectPractitionerId) return fail({ code: 'STANDING.EXCLUSION_INPUT_INVALID', category: 'validation', details: { missing: 'subjectPractitionerId' } });
      const declared = await declaredConflictFacts(ctx, input.subjectPractitionerId);
      if (!declared.ok) return declared;
      facts = [...declared.value];
      if (input.subjectUserId) facts.push({ userId: input.subjectUserId, rule: 'is_subject' });
    }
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
