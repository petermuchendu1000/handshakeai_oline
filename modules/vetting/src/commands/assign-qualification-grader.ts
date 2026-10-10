/**
 * vetting.AssignQualificationGrader (12 §5.1; A-02 results queue; C10). A qa_lead (or the handover job) assigns the
 * grader who issues the result: a Referee qualified in the field (16 `GetRefereeEligibilityForField`) or a staff
 * reviewer with `qualification_results:decide`, never someone in the case's conflict exclusions.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getAttempt, updateAttempt } from '../infra/attempts-repo';
import { getQualification } from '../infra/qualifications-repo';
import { callUpstream, GetConflictExclusions, GetRefereeEligibilityForField } from '../infra/upstream';
import { errorsOf, isStaffWith, isSystemFor, vfail, lockAttempt } from './support';

export const AssignQualificationGrader = defineCommand({
  name: 'vetting.AssignQualificationGrader',
  input: z.object({ attemptId: z.uuid(), graderKind: z.enum(['referee', 'staff']), graderId: z.uuid(), lockVersion: z.number().int().optional() }),
  output: z.object({ attemptId: z.uuid(), graderId: z.uuid() }),
  consequential: false,
  errors: errorsOf('graderNotFieldQualified', 'actorExcludedByConflict', 'invalidState', 'notFound', 'dependencyUnavailable'),
  authorize: (actor) => isStaffWith(actor, ['qa_lead']) || isSystemFor(actor, ['vetting.grader_handover']),
  handler: async (ctx, input) => {
    const attempt = await lockAttempt(ctx, input.attemptId);
    if (!attempt) return vfail('notFound');
    if (attempt.status !== 'graded' && attempt.status !== 'submitted') return vfail('invalidState', { status: attempt.status });
    const qual = await getQualification(ctx.tx, attempt.qualificationId);
    if (!qual) return vfail('notFound');
    if (input.graderKind === 'referee') {
      if (input.graderId === attempt.practitionerId) return vfail('actorExcludedByConflict');
      const eligible = await callUpstream(ctx.query, ctx.tx, GetRefereeEligibilityForField, { practitionerId: input.graderId, fieldId: qual.fieldId });
      if (!eligible.available) return vfail('dependencyUnavailable', { query: 'quality.GetRefereeEligibilityForField' });
      if (!eligible.value.eligible) return vfail('graderNotFieldQualified');
    }
    const ex = await callUpstream(ctx.query, ctx.tx, GetConflictExclusions, { caseType: 'qualification_attempt', caseId: attempt.id });
    if (!ex.available) return vfail('dependencyUnavailable', { query: 'standing.GetConflictExclusions' });
    if (ex.value.excludedUserIds.includes(input.graderId)) return vfail('actorExcludedByConflict');
    return ctx.asWriter('vetting', async (w) => {
      const moved = await updateAttempt(w, attempt.id, { graderId: input.graderId }, input.lockVersion);
      if (!moved) return vfail('invalidState', { reason: 'lock_version' });
      await ctx.recordAudit({ action: 'edit', objectType: 'qualification_attempt', objectId: attempt.id, subjectPractitionerId: attempt.practitionerId, details: { grader_kind: input.graderKind } });
      return ok({ attemptId: attempt.id, graderId: input.graderId });
    });
  },
});
