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
   * `challenge` (16 §4.2), `application` and `qualification_attempt` (12 §4.1) are computed from the facts 18 owns
   * for a case with a practitioner subject: that person's declared conflicts (10's `ListDeclaredConflicts`) and the
   * person themself under `is_subject`. The owning module's own rules stay the owner's and are merged there — 16's
   * original Referee, review chain, adjudicators and referral partners; 12's field scope — because 18 holds none
   * of them. 12 normally computes through `standing.compute_conflict_exclusions` from `writer_vetting` inside its
   * own decision transaction (the OHS kernel route, 12 §1); this command is the same computation for a job or the
   * appeals lead, and the two meet on the same rows because exclusions only grow.
   */
  input: z.object({
    caseType: z.enum(['account_review', 'appeal', 'challenge', 'application', 'qualification_attempt']),
    caseId: z.string().min(1),
    reviewerUserId: z.uuid().optional(),
    /** Required for `challenge`, `application` and `qualification_attempt`: the practitioner the case is about. */
    subjectPractitionerId: z.uuid().optional(),
    /** That person's user id, recorded under `is_subject`. */
    subjectUserId: z.uuid().optional(),
  }),
  output: z.object({ added: z.number().int() }),
  authorize: (actor) => isSystem(actor, COMPUTE_EXCLUSIONS_JOB) || (isSignedIn(actor) && hasStaffRole(actor, 'appeals_lead')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.caseId);
    if (!id) return fail(STANDING_ERRORS.notFound);
    let facts: { userId: string; rule: string; sourceRefType?: string; sourceRefId?: string }[] = [];
    if (input.caseType === 'challenge' || input.caseType === 'application' || input.caseType === 'qualification_attempt') {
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
