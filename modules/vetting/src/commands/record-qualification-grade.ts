/**
 * vetting.RecordQualificationGrade (12 §5.1, §3.3, §4.3). System, on `quality.review.approved` for a qualification
 * submission, `quality.challenge.decided` for a brief, and `work.brief.voided` / `.reported` (exclusion). Copies the
 * criterion bands from 16 (`GetReviewOutcomesForAttempt`) into an append-only grade row; once every included brief of
 * a submitted attempt is graded, the attempt is `graded` with the mechanically proposed band (§4.3 item 4) and the
 * first grading Referee becomes its grader.
 */
import { defineCommand, ok, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { proposeBand } from '../domain/qualification';
import { CriterionBandsV1 } from '../domain/schemas';
import { currentGrades, getAttempt, insertGrade, listAttempts, updateAttempt } from '../infra/attempts-repo';
import { getBandScheme, getVersion } from '../infra/qualifications-repo';
import { callUpstream, GetQualificationRun, GetReviewOutcomesForAttempt } from '../infra/upstream';
import { errorsOf, isSystemFor, vfail, lockAttempt } from './support';

export const RecordQualificationGrade = defineCommand({
  name: 'vetting.RecordQualificationGrade',
  input: z.object({ attemptId: z.uuid().optional(), practitionerId: z.uuid().optional(), briefId: z.uuid().optional(), kind: z.enum(['review', 'excluded']), reviewId: z.uuid().optional(), submissionId: z.uuid().optional() }),
  output: z.object({ gradeId: z.uuid().nullable(), attemptStatus: z.string(), proposedBandCode: z.string().nullable() }),
  consequential: false,
  errors: errorsOf('notFound', 'dependencyUnavailable', 'invalidState'),
  authorize: (actor) => isSystemFor(actor, ['vetting.on_review_approved', 'vetting.on_brief_voided', 'vetting.on_brief_reported', 'vetting.on_challenge_decided']),
  handler: async (ctx, raw) => {
    // 15's and 16's events name the brief or the review; the attempt is found among the practitioner's open attempts.
    const located = await locateAttempt(ctx, raw);
    if (located === null) return ok({ gradeId: null, attemptStatus: 'unknown', proposedBandCode: null });
    const input = { ...raw, attemptId: located.attemptId, briefId: located.briefId };
    const attempt = await lockAttempt(ctx, input.attemptId);
    if (!attempt) return vfail('notFound');
    if (attempt.status === 'result_issued' || attempt.status === 'expired' || attempt.status === 'withdrawn') return ok({ gradeId: null, attemptStatus: attempt.status, proposedBandCode: attempt.proposedBandCode });
    const existing = (await currentGrades(ctx.tx, attempt.id)).find((g) => g.briefId === input.briefId) ?? null;
    let grade: { status: 'graded' | 'excluded'; bands: Record<string, string> | null; reviewId: string | null; submissionId: string | null; refereeId: string | null };
    if (input.kind === 'excluded') {
      grade = { status: 'excluded', bands: null, reviewId: null, submissionId: null, refereeId: null };
    } else {
      const outcomes = await callUpstream(ctx.query, ctx.tx, GetReviewOutcomesForAttempt, { attemptId: attempt.id });
      if (!outcomes.available) return vfail('dependencyUnavailable', { query: 'quality.GetReviewOutcomesForAttempt', code: outcomes.code });
      const review = outcomes.value.reviews.find((r) => r.briefId === input.briefId && (raw.reviewId === undefined || r.reviewId === raw.reviewId));
      if (!review) return vfail('dependencyUnavailable', { reason: 'review_not_found' });
      const bands = CriterionBandsV1.safeParse(review.criterionBands);
      if (!bands.success) return vfail('invalidState', { reason: 'criterion_bands_invalid' });
      grade = { status: 'graded', bands: bands.data, reviewId: review.reviewId, submissionId: review.submissionId ?? input.submissionId ?? null, refereeId: review.refereeId ?? null };
    }
    // Idempotent: the same review (or exclusion) already recorded as the current grade of the brief.
    if (existing && existing.status === grade.status && existing.reviewId === grade.reviewId) return ok({ gradeId: existing.id, attemptStatus: attempt.status, proposedBandCode: attempt.proposedBandCode });
    const version = await getVersion(ctx.tx, attempt.qualificationVersionId);
    if (!version) return vfail('notFound');
    return ctx.asWriter('vetting', async (w) => {
      const gradeId = await insertGrade(w, { attemptId: attempt.id, briefId: input.briefId, submissionId: grade.submissionId, reviewId: grade.reviewId, status: grade.status, criterionBands: grade.bands, refereeId: grade.refereeId, supersedesId: existing?.id ?? null });
      const grades = await currentGrades(w, attempt.id);
      const graded = grades.filter((g) => g.status === 'graded');
      const excluded = grades.filter((g) => g.status === 'excluded');
      let status = attempt.status;
      let proposed = attempt.proposedBandCode;
      if (attempt.status === 'submitted' && graded.length + excluded.length >= version.briefCount && graded.length > 0) {
        const scheme = await getBandScheme(w, version.bandSchemeId);
        const p = proposeBand(version.criteria, graded.map((g) => g.criterionBands ?? {}), scheme?.bands ?? [], version.aggregationMethod);
        if (p !== null) {
          status = 'graded';
          proposed = p.band;
        }
      }
      await updateAttempt(w, attempt.id, {
        gradedBriefCount: graded.length, excludedBriefCount: excluded.length, status, proposedBandCode: proposed,
        graderId: attempt.graderId ?? graded.find((g) => g.refereeId !== null)?.refereeId ?? null,
      });
      return ok({ gradeId, attemptStatus: status, proposedBandCode: proposed });
    });
  },
});

/** Finds the qualification attempt (and brief) a 15/16 event refers to; null when it is not a qualification brief. */
export async function locateAttempt(ctx: CommandContext, input: { attemptId?: string | undefined; practitionerId?: string | undefined; briefId?: string | undefined; reviewId?: string | undefined }): Promise<{ attemptId: string; briefId: string } | null> {
  if (input.attemptId !== undefined && input.briefId !== undefined) return { attemptId: input.attemptId, briefId: input.briefId };
  const candidates = input.attemptId !== undefined ? [input.attemptId] : input.practitionerId !== undefined ? (await listAttempts(ctx.tx, { practitionerId: input.practitionerId, statuses: ['in_progress', 'submitted', 'graded'] })).map((a) => a.id) : [];
  for (const attemptId of candidates) {
    if (input.reviewId !== undefined) {
      const outcomes = await callUpstream(ctx.query, ctx.tx, GetReviewOutcomesForAttempt, { attemptId });
      const review = outcomes.available ? outcomes.value.reviews.find((r) => r.reviewId === input.reviewId) : undefined;
      if (review) return { attemptId, briefId: review.briefId };
    } else if (input.briefId !== undefined) {
      const run = await callUpstream(ctx.query, ctx.tx, GetQualificationRun, { attemptId });
      if (run.available && run.value.briefs.some((b) => b.briefId === input.briefId)) return { attemptId, briefId: input.briefId };
    }
  }
  return null;
}
