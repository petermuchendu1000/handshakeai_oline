/**
 * vetting.IssueQualificationResult (12 §5.1, §3.3, §4.3 item 5; W-05, A-03; C8, C10, VET-1, VET-6, VET-7). A human
 * grader issues the result against the attempt's pinned version: the assigned Referee (in field) or a field-scoped
 * staff reviewer with `qualification_results:decide`, never the system. One reason per criterion; a band different
 * from the proposed band needs a written override reason. DR `QUAL-RESULT/issue` with the rendered E-14 as the
 * practitioner snapshot and the challenge route (C10); stops `SLA-QUAL-RESULT`; emits
 * `vetting.qualification_result.issued`.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { VettingQualificationResultIssued } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { utcDate } from '../domain/dates';
import { checkIssue, meetsBand, resultDates } from '../domain/qualification';
import { AnchorV1, bandCode, criterionKey } from '../domain/schemas';
import { insertCriteria, insertResult, listAttempts, updateAttempt } from '../infra/attempts-repo';
import { sha256Hex } from '../infra/hash';
import { stopClockIfOpen } from '../infra/kernel';
import { readNumber } from '../infra/parameters';
import { getBandScheme, getQualification, getVersion } from '../infra/qualifications-repo';
import { sql } from '../infra/rows';
import { putText } from '../infra/texts';
import { callUpstream, GetRefereeEligibilityForField } from '../infra/upstream';
import { refreshOpenChecklists } from './qualification-support';
import { conflictCheck, errorsOf, fieldTaxonomy, isPractitioner, isStaffWith, roleLabel, staffCan, vfail, lockAttempt } from './support';

/**
 * RESULT_EVENT_NOTE: `@pantheons/contracts/vetting` (generated from 12 §5.3) requires `application_id` and
 * `supersedes_result_id` on `vetting.qualification_result.issued`, but an initial result supersedes nothing and an
 * optional qualification has no application (D-36). The payload omits them when absent; until the document marks
 * them optional and the contract is regenerated, such emits fail validation (EVENT_PAYLOAD_INVALID). Reported.
 */
export const RESULT_EVENT_NOTE = 'vetting.qualification_result.issued optional fields';

export const RESULT_SNAPSHOT_TEMPLATE = 'vetting.e14.fallback.v1';

export const IssueQualificationResult = defineCommand({
  name: 'vetting.IssueQualificationResult',
  input: z.object({
    attemptId: z.uuid(),
    criteria: z.array(z.object({ key: criterionKey, bandCode, reason: z.string().trim().max(2000), evidenceSubmissionId: z.uuid().nullable().default(null), evidenceAnchor: AnchorV1.nullable().default(null), clauseId: z.uuid().nullable().default(null) })).min(1).max(6),
    summary: z.string().trim().min(1).max(3000),
    bandCode,
    bandOverrideReason: z.string().trim().max(2000).nullable().default(null),
  }),
  output: z.object({ resultId: z.uuid(), outcome: z.enum(['qualified', 'not_qualified']), decisionRecordRef: z.string() }),
  consequential: true,
  reasonFamily: 'QUAL-RESULT',
  errors: errorsOf('notGraded', 'criterionReasonRequired', 'bandOverrideReasonRequired', 'graderNotFieldQualified', 'actorExcludedByConflict', 'criteriaInvalid', 'notFound'),
  authorize: (actor) => isPractitioner(actor) || isStaffWith(actor, ['vetting_reviewer', 'qa_lead']),
  handler: async (ctx, input) => {
    const attempt = await lockAttempt(ctx, input.attemptId);
    if (!attempt) return vfail('notFound');
    if (attempt.status !== 'graded' || attempt.proposedBandCode === null) return vfail('notGraded', { status: attempt.status });
    const version = await getVersion(ctx.tx, attempt.qualificationVersionId);
    const qual = await getQualification(ctx.tx, attempt.qualificationId);
    if (!version || !qual) return vfail('notFound');
    const scheme = await getBandScheme(ctx.tx, version.bandSchemeId);
    const bands = scheme?.bands ?? [];
    const tax = await fieldTaxonomy(ctx);
    const fieldLabel = tax?.get(qual.fieldId)?.label ?? null;

    // C8: a human grader in the field. Practitioners only as the assigned, field-qualified Referee.
    let decidedByKind: 'referee' | 'staff';
    let decidedBy: string;
    let label: string;
    if (ctx.actor.kind === 'practitioner') {
      if (attempt.graderId !== ctx.actor.practitionerId) return vfail('graderNotFieldQualified', { reason: 'not_assigned' });
      const rows = await sql(ctx.tx)<{ ok: boolean }[]>`select app.is_referee_for(${qual.fieldId}::uuid) as ok`;
      const eligibility = await callUpstream(ctx.query, ctx.tx, GetRefereeEligibilityForField, { practitionerId: ctx.actor.practitionerId as string, fieldId: qual.fieldId });
      if (rows[0]?.ok !== true && !(eligibility.available && eligibility.value.eligible)) return vfail('graderNotFieldQualified');
      decidedByKind = 'referee';
      decidedBy = ctx.actor.practitionerId as string;
      const level = eligibility.available ? (eligibility.value.levelLabel ?? null) : null;
      label = ['Referee', fieldLabel, level].filter((p): p is string => p !== null).join(', ');
    } else {
      if (!(await staffCan(ctx, 'qualification_results:decide', qual.fieldId))) return vfail('graderNotFieldQualified');
      decidedByKind = 'staff';
      decidedBy = ctx.actor.userId as string;
      label = roleLabel(ctx.actor, fieldLabel, ['qa_lead', 'vetting_reviewer']);
    }
    const conflict = await conflictCheck(ctx, attempt.id, attempt.practitionerId, 'qualification_attempt');
    if (!conflict.ok) return conflict;
    if (conflict.value.excluded) return vfail('actorExcludedByConflict');

    const refusal = checkIssue(version.criteria, input.criteria, bands, input.bandCode, attempt.proposedBandCode, input.bandOverrideReason);
    if (refusal === 'criterion_reason_required') return vfail('criterionReasonRequired');
    if (refusal === 'band_override_reason_required') return vfail('bandOverrideReasonRequired');
    if (refusal !== null) return vfail('criteriaInvalid');

    const outcome = meetsBand(bands, input.bandCode, version.thresholdBandCode) ? 'qualified' : 'not_qualified';
    const window = await readNumber(ctx, 'C10.challenge_window_days');
    if (!window.ok) return window;
    const counted = (await listAttempts(ctx.tx, { practitionerId: attempt.practitionerId, qualificationId: qual.id })).filter((a) => a.countsTowardLimit).length;
    const dates = resultDates({ today: utcDate(ctx.now), challengeWindowDays: window.value, outcome, attemptsLeft: version.maxAttempts - counted, cooloffDays: version.cooloffDays, validForDays: version.validForDays });

    const bandLabel = (code: string) => bands.find((b) => b.code === code)?.practitioner_label ?? code;
    const snapshotText = [
      `${qual.name}: ${outcome === 'qualified' ? 'qualified' : 'not qualified this time'}`,
      `Your band: ${bandLabel(input.bandCode)} (threshold: ${bandLabel(version.thresholdBandCode)})`,
      ...version.criteria.map((c) => {
        const g = input.criteria.find((x) => x.key === c.key);
        return `${c.label}: ${g ? bandLabel(g.bandCode) : ''}. ${g?.reason ?? ''}`;
      }),
      input.summary,
      `Decided by: ${label}`,
      `You can ask for a review until ${dates.challengeDeadlineOn}.`,
    ].join('\n');
    const dr = await ctx.recordDecision({
      action: 'QUAL-RESULT/issue', reasonCode: outcome === 'qualified' ? 'QUAL-RESULT/qualified' : 'QUAL-RESULT/not_qualified', reasoning: input.summary,
      subject: { type: 'qualification_attempt', id: attempt.id }, subjectPractitionerId: attempt.practitionerId, commitments: ['C8', 'C10'],
      snapshot: { templateVersionId: RESULT_SNAPSHOT_TEMPLATE, channel: 'in_app', text: snapshotText, sha256: await sha256Hex(snapshotText) },
      reviewRoute: { type: 'challenge', slaCode: 'SLA-CHALLENGE' }, actorFieldId: qual.fieldId, facts: { band_code: input.bandCode, proposed_band_code: attempt.proposedBandCode },
    });
    if (!dr.ok) return dr;
    const issued = await ctx.asWriter('vetting', async (w) => {
      const summarySha = await putText(w, 'result_summary', input.summary, attempt.practitionerId);
      const overrideSha = input.bandCode !== attempt.proposedBandCode && input.bandOverrideReason ? await putText(w, 'band_override_reason', input.bandOverrideReason, attempt.practitionerId) : null;
      const resultId = await insertResult(w, {
        attemptId: attempt.id, practitionerId: attempt.practitionerId, qualificationVersionId: version.id, outcome, bandCode: input.bandCode, proposedBandCode: attempt.proposedBandCode as string,
        thresholdBandCode: version.thresholdBandCode, bandSchemeVersion: scheme?.versionNo ?? 1, bandOverrideReasonSha256: overrideSha, summarySha256: summarySha,
        isPartiallyGraded: attempt.excludedBriefCount > 0, decidedByKind, decidedBy, decidedByRoleLabel: label, decisionRecordId: toUuid(dr.value.decisionRecordId), cause: 'initial',
        supersedesResultId: null, challengeDeadlineOn: dates.challengeDeadlineOn, retakeAvailableOn: dates.retakeAvailableOn, validUntil: dates.validUntil, issuedAt: ctx.now,
      });
      const criteria = [];
      for (const c of input.criteria) {
        criteria.push({ resultId, criterionKey: c.key, bandCode: c.bandCode, reasonSha256: await putText(w, 'criterion_reason', c.reason, attempt.practitionerId), evidenceSubmissionId: c.evidenceSubmissionId, evidenceAnchor: c.evidenceAnchor, clauseId: c.clauseId });
      }
      await insertCriteria(w, criteria);
      if (attempt.slaClockId !== null) await stopClockIfOpen(w, attempt.slaClockId, 'result_issued', ctx.actor);
      await updateAttempt(w, attempt.id, { status: 'result_issued' });
      const emitted = await ctx.emit(
        VettingQualificationResultIssued,
        { qualification_result_id: resultId, ...(attempt.applicationId ? { application_id: attempt.applicationId } : {}), practitioner_id: attempt.practitionerId, qualification_id: qual.id, outcome, band_code: input.bandCode } as never, // contract gap: see RESULT_EVENT_NOTE
        { aggregateId: resultId, subjectPractitionerId: attempt.practitionerId },
      );
      if (!emitted.ok) return emitted;
      return ok({ resultId, outcome, decisionRecordRef: dr.value.ref });
    });
    if (issued.ok) await refreshOpenChecklists(ctx, attempt.practitionerId);
    return issued;
  },
});
