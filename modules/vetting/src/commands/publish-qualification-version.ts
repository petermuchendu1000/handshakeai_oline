/**
 * vetting.PublishQualificationVersion (12 §5.1, §3.5; C1, VET-5). Two people: the publisher and a qa_lead approver.
 * Guards: a valid rate card (17 `GetRateCard`, fail closed: C1), a `live`/`scheduled` Standard version for written
 * formats (13), a published band scheme containing the threshold, 2–6 criteria with clauses, an estimate range, and
 * no proctoring unless D-72 allows it (it does not yet). DR `QUAL-DEF/publish`; emits `vetting.qualification.published`.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { VettingQualificationPublished } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { checkPublish } from '../domain/qualification';
import { getBandScheme, publishVersion } from '../infra/qualifications-repo';
import { callUpstream, GetRateCard, GetStandardVersion } from '../infra/upstream';
import { errorsOf, isStaffWith, staffCan, vfail, lockQualificationVersion, lockQualification } from './support';

const REFUSAL_TO_ERROR = {
  rate_card_required: 'rateCardRequired',
  standard_version_not_live: 'standardVersionNotLive',
  criteria_invalid: 'criteriaInvalid',
  band_scheme_invalid: 'bandSchemeInvalid',
  same_person_cannot_approve: 'samePersonCannotApprove',
  proctoring_not_allowed: 'proctoringNotAllowed',
} as const;

export const PublishQualificationVersion = defineCommand({
  name: 'vetting.PublishQualificationVersion',
  input: z.object({ versionId: z.uuid(), approvedBy: z.uuid(), reasonCode: z.string().regex(/^QUAL-DEF\/[a-z0-9_]+$/), reasoning: z.string().trim().min(1).max(2000) }),
  output: z.object({ versionId: z.uuid(), decisionRecordRef: z.string() }),
  consequential: true,
  reasonFamily: 'QUAL-DEF',
  errors: errorsOf('rateCardRequired', 'standardVersionNotLive', 'criteriaInvalid', 'samePersonCannotApprove', 'bandSchemeInvalid', 'proctoringNotAllowed', 'notFound', 'invalidState'),
  authorize: (actor) => isStaffWith(actor, ['qa_lead', 'supply_ops']),
  handler: async (ctx, input) => {
    const version = await lockQualificationVersion(ctx, input.versionId);
    if (!version) return vfail('notFound');
    if (version.status !== 'draft') return vfail('invalidState', { status: version.status });
    const qual = await lockQualification(ctx, version.qualificationId);
    if (!qual) return vfail('notFound');
    if (!(await staffCan(ctx, 'qualifications:configure', qual.fieldId))) return vfail('invalidState', { reason: 'not_field_scoped' });
    const scheme = await getBandScheme(ctx.tx, version.bandSchemeId);
    const rate = await callUpstream(ctx.query, ctx.tx, GetRateCard, { paySubject: 'qualification', fieldId: qual.fieldId, level: null, payLocationGroup: null, at: ctx.now });
    let standardState: 'live' | 'scheduled' | 'other' | 'none' = 'none';
    if (version.standardVersionId !== null) {
      // Only the version's status is read, so ask 13 for the header: its full answer carries every clause body
      // and comment, which the publish guard has no use for.
      const sv = await callUpstream(ctx.query, ctx.tx, GetStandardVersion, { standardVersionId: version.standardVersionId, headerOnly: true });
      standardState = !sv.available ? 'other' : sv.value.status === 'live' || sv.value.status === 'scheduled' ? sv.value.status : 'other';
    }
    const refusal = checkPublish({
      format: version.format, criteria: version.criteria, estimateMinSeconds: version.estimateMinSeconds, estimateMaxSeconds: version.estimateMaxSeconds,
      rateCardValid: rate.available && rate.value !== null && rate.value.rateCardId === version.rateCardId, standardVersionState: standardState,
      bandSchemePublished: scheme?.status === 'published', thresholdInScheme: scheme?.bands.some((b) => b.code === version.thresholdBandCode) ?? false,
      proctoring: version.proctoring, proctoringAllowed: false, publishedBy: ctx.actor.userId as string, approvedBy: input.approvedBy, aggregationMethod: version.aggregationMethod,
    });
    if (refusal !== null) return vfail(REFUSAL_TO_ERROR[refusal]);
    const dr = await ctx.recordDecision({
      action: 'QUAL-DEF/publish', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'qualification_version', id: version.id },
      secondApproverUserId: input.approvedBy, commitments: ['C1', 'C8'], actorFieldId: qual.fieldId,
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('vetting', async (w) => {
      // qualification_versions.decision_record_id is a uuid column; `decisionRecordId` is the typed form (`dcr_…`).
      await publishVersion(w, { versionId: version.id, qualificationId: qual.id, publishedBy: ctx.actor.userId as string, approvedBy: input.approvedBy, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      const emitted = await ctx.emit(VettingQualificationPublished, { qualification_id: qual.id, version_id: version.id, field_id: qual.fieldId, format: version.format }, { aggregateId: qual.id });
      if (!emitted.ok) return emitted;
      return ok({ versionId: version.id, decisionRecordRef: dr.value.ref });
    });
  },
});
