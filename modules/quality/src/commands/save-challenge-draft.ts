/**
 * quality.SaveChallengeDraft (16 §5.1, §3.4; E-28, E-14, E-22): the author's draft challenge on a decisive review,
 * a qualification result or a calibration reference, autosaved while the window is open.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { GetQualificationResult } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { isPractitioner, practitionerIdOf } from '../infra/access';
import { assessmentById } from '../infra/assessments';
import { challengeById, challengesWhere, insertChallenge, replacePoints, updateDraft } from '../infra/challenges';
import { roundById } from '../infra/gold';
import { issuesForReview, reviewById } from '../infra/reviews';
import { guarded, q } from '../infra/sql';
import { callUpstream } from '../infra/upstream';
import { addDays, param, qfail } from './common';

const point = z.object({ pointKind: z.enum(['overall_outcome', 'issue', 'clause_applied', 'criterion_band', 'reference_verdict']), issueId: z.uuid().nullable().default(null), criterionKey: z.string().max(100).nullable().default(null) });

export const SaveChallengeDraft = defineCommand({
  name: 'quality.SaveChallengeDraft',
  input: z.object({
    challengeId: z.uuid().optional(),
    subject: z.discriminatedUnion('type', [
      z.object({ type: z.literal('review'), reviewId: z.uuid() }),
      z.object({ type: z.literal('qualification_result'), resultId: z.uuid() }),
      z.object({ type: z.literal('calibration_reference'), calibrationResultId: z.uuid() }),
    ]),
    points: z.array(point).max(50).default([]),
    statement: z.string().max(5000).nullable().default(null),
    attachmentFileIds: z.array(z.uuid()).max(10).default([]),
  }),
  output: z.object({ challengeId: z.uuid(), ref: z.string(), windowClosesAt: z.string() }),
  consequential: false,
  errors: ['QUALITY.NOT_SUBJECT_AUTHOR', 'QUALITY.CHALLENGE_WINDOW_CLOSED'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const me = practitionerIdOf(ctx.actor);
      if (input.challengeId) {
        const c = await challengeById(w, input.challengeId, true);
        if (!c || c.practitionerId !== me) return qfail('notFound');
        if (c.status !== 'draft') return qfail('invalidTransition');
        if (c.windowClosesAt <= ctx.now) return qfail('challengeWindowClosed');
        return guarded(w, async (sql) => {
          await updateDraft(sql, c.id, input.statement, input.attachmentFileIds);
          await replacePoints(sql, c.id, c.labOrgId, input.points);
          return ok({ challengeId: c.id, ref: c.ref, windowClosesAt: c.windowClosesAt });
        });
      }
      let row: Parameters<typeof insertChallenge>[1];
      const s = input.subject;
      if (s.type === 'review') {
        const review = await reviewById(w, s.reviewId);
        if (!review || review.authorPractitionerId !== me) return qfail('notSubjectAuthor');
        if (!review.isDecisive || review.status !== 'decided' || !['standard', 'escalation'].includes(review.reviewKind) || review.decision === 'escalated') return qfail('invalidTransition', { reason: 'not_challengeable' });
        const a = await assessmentById(w, review.assessmentId);
        if (!a?.challengeWindowClosesAt || a.challengeWindowClosesAt <= ctx.now) return qfail('challengeWindowClosed');
        const issueIds = new Set((await issuesForReview(w, review.id)).map((i) => i.id));
        if (input.points.some((p) => p.issueId !== null && !issueIds.has(p.issueId))) return qfail('notFound', { reason: 'issue_not_in_review' });
        const open = await challengesWhere(w, `review_id = $1 and status in ('draft','submitted','assigned')`, [review.id]);
        if (open.some((x) => x.practitionerId === me && x.status === 'draft')) {
          const d = open.find((x) => x.status === 'draft') as (typeof open)[number];
          return guarded(w, async (sql) => {
            await updateDraft(sql, d.id, input.statement, input.attachmentFileIds);
            await replacePoints(sql, d.id, d.labOrgId, input.points);
            return ok({ challengeId: d.id, ref: d.ref, windowClosesAt: d.windowClosesAt });
          });
        }
        if (open.length > 0) return qfail('challengeAlreadyOpen');
        row = { labOrgId: review.labOrgId, subjectType: 'review', reviewId: review.id, qualificationResultId: null, calibrationResultId: null, goldItemId: null, practitionerId: me, fieldId: review.fieldId, standardVersionId: review.standardVersionId, statement: input.statement, attachmentFileIds: input.attachmentFileIds, windowClosesAt: a.challengeWindowClosesAt };
      } else if (s.type === 'calibration_reference') {
        const res = await q(w)<{ round_id: string; gold_item_id: string; lab_org_id: string | null }[]>`select calibration_round_id as round_id, gold_item_id, lab_org_id from quality.calibration_results where id = ${s.calibrationResultId}`;
        const r0 = res[0];
        if (!r0) return qfail('notFound');
        const round = await roundById(w, r0.round_id, true);
        if (!round || round.practitionerId !== me) return qfail('notSubjectAuthor');
        if (!round.completedAt) return qfail('invalidTransition', { reason: 'round_not_completed' });
        const days = await param(ctx, 'C10.challenge_window_days');
        if (!days.ok) return days;
        const closes = addDays(round.completedAt, days.value);
        if (closes <= ctx.now) return qfail('challengeWindowClosed');
        const sv = await q(w)<{ standard_version_id: string }[]>`select standard_version_id from quality.gold_set_versions where id = ${round.goldSetVersionId}`;
        row = { labOrgId: r0.lab_org_id, subjectType: 'calibration_reference', reviewId: null, qualificationResultId: null, calibrationResultId: s.calibrationResultId, goldItemId: r0.gold_item_id, practitionerId: me, fieldId: round.fieldId, standardVersionId: (sv[0] as { standard_version_id: string }).standard_version_id, statement: input.statement, attachmentFileIds: input.attachmentFileIds, windowClosesAt: closes };
      } else {
        const result = await callUpstream(ctx.query, ctx.tx, GetQualificationResult, { resultId: s.resultId });
        if (!result.ok) return result;
        const r = result.value;
        if (!r?.result) return qfail('notFound');
        const closes = new Date(`${r.result.challengeDeadlineOn}T23:59:59Z`).toISOString();
        if (closes <= ctx.now) return qfail('challengeWindowClosed');
        // [decided in build] the version that applied is the pin of the practitioner's qualification submissions in the field.
        const pin = await q(w)<{ standard_version_id: string }[]>`
          select standard_version_id from quality.submission_assessments where author_practitioner_id = ${me} and purpose = 'qualification' and field_id = ${r.fieldId} order by created_at desc limit 1`;
        if (!pin[0]) return qfail('notFound', { reason: 'no_qualification_submission' });
        row = { labOrgId: null, subjectType: 'qualification_result', reviewId: null, qualificationResultId: s.resultId, calibrationResultId: null, goldItemId: null, practitionerId: me, fieldId: r.fieldId, standardVersionId: pin[0].standard_version_id, statement: input.statement, attachmentFileIds: input.attachmentFileIds, windowClosesAt: closes };
      }
      return guarded(w, async (sql) => {
        const created = await insertChallenge(sql, row);
        await replacePoints(sql, created.id, row.labOrgId, input.points);
        return ok({ challengeId: created.id, ref: created.ref, windowClosesAt: row.windowClosesAt });
      });
    }),
});
