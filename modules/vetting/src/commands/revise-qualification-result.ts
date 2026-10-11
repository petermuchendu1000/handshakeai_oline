/**
 * vetting.ReviseQualificationResult (12 §5.1, §4.7; C10, VET-8). System, on `quality.challenge.decided` (revised or
 * overturned) or an appeal remedy on a result. Writes a superseding result whose decision reference is the source
 * Decision Record (16's challenge decision or 18's appeal decision; no DR of its own). Criterion rows are copied,
 * with the changed bands and reasons. Emits `vetting.qualification_result.issued` with `supersedes_result_id`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingQualificationResultIssued } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { meetsBand } from '../domain/qualification';
import { bandCode, criterionKey } from '../domain/schemas';
import { criteriaOf, currentResults, getAttempt, getResult, insertCriteria, insertResult } from '../infra/attempts-repo';
import { getBandScheme, getVersion } from '../infra/qualifications-repo';
import { putText } from '../infra/texts';
import { callUpstream, GetDecisionRecord } from '../infra/upstream';
import { refreshOpenChecklists } from './qualification-support';
import { errorsOf, isSystemFor, vfail } from './support';

export const ReviseQualificationResult = defineCommand({
  name: 'vetting.ReviseQualificationResult',
  input: z.object({
    resultId: z.uuid(),
    sourceDecisionRecordId: z.uuid(),
    cause: z.enum(['challenge_outcome', 'appeal_outcome']),
    /** The second Referee or appeal reviewer; resolved from the source DR (18 `GetDecisionRecord`) when absent. */
    decidedBy: z.uuid().optional(),
    decidedByKind: z.enum(['referee', 'staff']).default('referee'),
    decidedByRoleLabel: z.string().min(1).max(200).optional(),
    newBandCode: bandCode.optional(),
    criteriaChanges: z.array(z.object({ key: criterionKey, bandCode, reason: z.string().trim().min(1).max(2000) })).max(6).default([]),
    summary: z.string().trim().min(1).max(3000),
  }),
  output: z.object({ resultId: z.uuid(), outcome: z.enum(['qualified', 'not_qualified']) }),
  consequential: false,
  errors: errorsOf('sourceDrRequired', 'notFound', 'invalidState'),
  authorize: (actor) => isSystemFor(actor, ['vetting.on_challenge_decided', 'vetting.on_appeal_decided']),
  handler: async (ctx, input) => {
    const previous = await getResult(ctx.tx, input.resultId);
    if (!previous) return vfail('notFound');
    const current = await currentResults(ctx.tx, { resultId: previous.id });
    if (current.length === 0) return vfail('invalidState', { reason: 'not_current' });
    if (previous.decisionRecordId === input.sourceDecisionRecordId) return vfail('sourceDrRequired');
    const attempt = await getAttempt(ctx.tx, previous.attemptId);
    const version = await getVersion(ctx.tx, previous.qualificationVersionId);
    if (!attempt || !version) return vfail('notFound');
    const bands = (await getBandScheme(ctx.tx, version.bandSchemeId))?.bands ?? [];
    const band = input.newBandCode ?? previous.bandCode;
    const outcome = meetsBand(bands, band, previous.thresholdBandCode) ? 'qualified' : 'not_qualified';
    const prevCriteria = await criteriaOf(ctx.tx, [previous.id]);
    let decidedBy = input.decidedBy ?? null;
    if (decidedBy === null) {
      // 18's input key is `decisionRecord`; its card is nullable and carries no actor user id (D-40), which this
      // append-only result row needs. Fail closed and name the gap rather than record a result decided by nobody.
      const dr = await callUpstream(ctx.query, ctx.tx, GetDecisionRecord, { decisionRecord: input.sourceDecisionRecordId });
      if (!dr.available || dr.value === null) return vfail('sourceDrRequired', { reason: 'source_dr_unreadable' });
      decidedBy = dr.value.actorUserId ?? null;
      if (decidedBy === null) return vfail('sourceDrRequired', { reason: 'source_dr_no_actor_user_id' });
    }
    const label = input.decidedByRoleLabel ?? (input.cause === 'challenge_outcome' ? 'Second Referee' : 'Appeals reviewer');
    const r = await ctx.asWriter('vetting', async (w) => {
      const summarySha = await putText(w, 'result_summary', input.summary, previous.practitionerId);
      const overrideSha = band !== previous.proposedBandCode ? await putText(w, 'band_override_reason', input.summary, previous.practitionerId) : null;
      const resultId = await insertResult(w, {
        ...previous, outcome, bandCode: band, bandOverrideReasonSha256: overrideSha, summarySha256: summarySha, decidedByKind: input.decidedByKind, decidedBy,
        decidedByRoleLabel: label, decisionRecordId: input.sourceDecisionRecordId, cause: input.cause, supersedesResultId: previous.id,
        retakeAvailableOn: outcome === 'qualified' ? null : previous.retakeAvailableOn, issuedAt: ctx.now,
      });
      const rows = [];
      for (const c of prevCriteria) {
        const change = input.criteriaChanges.find((x) => x.key === c.criterionKey);
        rows.push({ ...c, resultId, bandCode: change?.bandCode ?? c.bandCode, reasonSha256: change ? await putText(w, 'criterion_reason', change.reason, previous.practitionerId) : c.reasonSha256 });
      }
      await insertCriteria(w, rows);
      const emitted = await ctx.emit(
        VettingQualificationResultIssued,
        { qualification_result_id: resultId, ...(attempt.applicationId ? { application_id: attempt.applicationId } : {}), practitioner_id: previous.practitionerId, qualification_id: attempt.qualificationId, outcome, band_code: band, supersedes_result_id: previous.id } as never, // contract gap: see RESULT_EVENT_NOTE
        { aggregateId: resultId, subjectPractitionerId: previous.practitionerId, decisionRecordId: input.sourceDecisionRecordId },
      );
      if (!emitted.ok) return emitted;
      return ok({ resultId, outcome: outcome as 'qualified' | 'not_qualified' });
    });
    if (r.ok) await refreshOpenChecklists(ctx, previous.practitionerId);
    return r;
  },
});
