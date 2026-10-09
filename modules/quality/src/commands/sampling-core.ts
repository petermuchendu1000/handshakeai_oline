/**
 * Intake of one submission revision (16 §4.1): assessment with its sampling facts, rating observations, and the
 * event. Shared by `SampleSubmission` (the subscriber path) and `AutoAcceptSubmission`.
 */
import { ok, type CommandContext, type Result } from '@pantheons/kernel';
import { QualitySubmissionAccepted, QualitySubmissionSampled } from '@pantheons/contracts/quality';
import { z } from 'zod';
import type { BriefType, Purpose } from '../domain/agreement';
import { decideSampling, drawHex, type SamplingDecision } from '../domain/sampling';
import { activePolicy, assessmentBySubmission, authorSubmissionCounts, hasAuthenticityTrigger, insertAssessment, latestAssessmentForBrief, setAssessmentStatus, upsertObservations, type PolicyRow } from '../infra/assessments';
import { guarded } from '../infra/sql';
import { qualityPorts } from '../runtime';
import { params, tid } from './common';
import { project } from './projection';

export const submissionFacts = z.object({
  submissionId: z.uuid(),
  briefId: z.uuid(),
  itemId: z.uuid(),
  labOrgId: z.uuid().nullable(),
  projectId: z.uuid().nullable(),
  engagementId: z.uuid().nullable(),
  authorPractitionerId: z.uuid(),
  fieldId: z.uuid(),
  briefType: z.enum(['pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code']),
  purpose: z.enum(['production', 'pilot', 'qualification', 'calibration', 'ceiling', 'realism', 'gold_check']),
  standardVersionId: z.uuid(),
  revisionNo: z.number().int().min(1),
  submittedAt: z.iso.datetime({ offset: true }),
  answers: z.record(z.string(), z.unknown()).nullable(),
  /** When the Standard release that applies took effect (post_release stratum), if any. */
  releaseEffectiveAt: z.iso.datetime({ offset: true }).nullable().default(null),
});
export type SubmissionFacts = z.infer<typeof submissionFacts>;

export interface IntakeResult {
  assessmentId: string;
  status: string;
  sampled: boolean;
  reason: string;
  keyMissing: boolean;
  houseDefault: boolean;
  existing: boolean;
}

const RAMP_KEYS = ['quality.default_sample_rate_bps', 'quality.ramp_up_full_review_count', 'quality.post_release_full_review_count'] as const;

export async function intakeSubmission(ctx: CommandContext, f: SubmissionFacts, mode: 'sample' | 'auto_accept_only'): Promise<Result<IntakeResult>> {
  return ctx.asWriter('quality', async (w) => {
    const existing = await assessmentBySubmission(w, f.submissionId);
    if (existing) {
      return ok({ assessmentId: existing.id, status: existing.status, sampled: existing.isSampled, reason: existing.samplingReason, keyMissing: false, houseDefault: existing.reviewPolicyId === null, existing: true });
    }
    let policy: PolicyRow | null = null;
    if (f.engagementId && (f.purpose === 'production' || f.purpose === 'pilot' || f.purpose === 'ceiling' || f.purpose === 'realism' || f.purpose === 'gold_check')) {
      policy = await activePolicy(w, f.engagementId);
    }
    const defaults = await params(ctx, RAMP_KEYS);
    if (!defaults.ok) return defaults;
    const rates = policy
      ? { sampleRateBps: policy.sampleRateBps, rampUpFullReviewCount: policy.rampUpFullReviewCount, postReleaseFullReviewCount: policy.postReleaseFullReviewCount }
      : { sampleRateBps: defaults.value['quality.default_sample_rate_bps'], rampUpFullReviewCount: defaults.value['quality.ramp_up_full_review_count'], postReleaseFullReviewCount: defaults.value['quality.post_release_full_review_count'] };
    const previous = f.revisionNo > 1 ? await latestAssessmentForBrief(w, f.briefId) : null;
    const isRework = previous !== null && previous.status === 'rework_requested';
    const counts = await authorSubmissionCounts(w, f.authorPractitionerId, f.engagementId, f.releaseEffectiveAt);
    const keyring = qualityPorts().samplingKeys;
    const keyVersion = policy?.samplingKeyVersion ?? keyring.currentVersion() ?? 1;
    const draw = drawHex(keyring, keyVersion, 'review', f.submissionId);
    let decision: SamplingDecision = decideSampling(
      {
        purpose: f.purpose as Purpose,
        revisionNo: f.revisionNo,
        isReworkResubmission: isRework,
        authenticitySignalOnBriefOrOpenInvestigation: await hasAuthenticityTrigger(w, f.authorPractitionerId, f.briefId),
        authorPriorSubmissionsOnEngagement: counts.prior,
        authorSubmissionsSinceRelease: f.releaseEffectiveAt ? counts.sinceRelease : null,
      },
      rates,
      draw,
    );
    if (mode === 'auto_accept_only' && decision.isSampled) return ok({ assessmentId: '', status: 'not_auto_acceptable', sampled: true, reason: decision.reason, keyMissing: decision.keyMissing, houseDefault: policy === null, existing: false });
    // A rework revision past the cap goes straight to escalation (16 §3.1 "SampleSubmission [rework round over cap]").
    const reworkRound = isRework && previous ? previous.reworkRound + 1 : 0;
    const overCap = policy !== null && reworkRound > policy.reworkRoundCap;
    if (overCap) decision = { ...decision, reason: 'rework_resubmission', inclusionProbabilityBps: 10000, isSampled: true };
    const calibration = f.purpose === 'calibration' || f.purpose === 'gold_check';
    const accepted = !decision.isSampled;
    const status = overCap ? 'escalated' : accepted ? 'accepted' : 'awaiting_review';
    return guarded(w, async (sql) => {
      if (isRework && previous) await setAssessmentStatus(sql, previous.id, ['rework_requested'], 'superseded', { decidedAt: ctx.now });
      const assessmentId = await insertAssessment(sql, {
        labOrgId: f.labOrgId,
        submissionId: f.submissionId,
        briefId: f.briefId,
        itemId: f.itemId,
        engagementId: f.engagementId,
        authorPractitionerId: f.authorPractitionerId,
        fieldId: f.fieldId,
        briefType: f.briefType,
        purpose: f.purpose,
        standardVersionId: f.standardVersionId,
        revisionNo: f.revisionNo,
        previousAssessmentId: isRework && previous ? previous.id : null,
        reworkRound,
        reviewPolicyId: policy?.id ?? null,
        samplingReason: decision.reason,
        inclusionProbabilityBps: decision.inclusionProbabilityBps,
        samplingDrawHex: decision.drawHex,
        isSampled: decision.isSampled,
        status,
        acceptedVia: accepted ? (calibration ? 'calibration_scored' : 'auto_accept') : null,
        decidedAt: accepted ? ctx.now : null,
      });
      await upsertObservations(
        sql,
        project(
          {
            labOrgId: f.labOrgId,
            projectId: f.projectId ?? policy?.projectId ?? null,
            engagementId: f.engagementId,
            itemId: f.itemId,
            briefType: f.briefType as BriefType,
            purpose: f.purpose,
            standardVersionId: f.standardVersionId,
            fieldId: f.fieldId,
            raterPractitionerId: f.authorPractitionerId,
            raterRole: f.purpose === 'ceiling' ? 'ceiling_rater' : 'author',
            sourceType: 'submission',
            sourceId: f.submissionId,
            revisionNo: f.revisionNo,
            isIndependent: true,
            observedAt: f.submittedAt,
          },
          f.answers,
        ),
      );
      const meta = { aggregateId: assessmentId, tenantId: f.labOrgId, subjectPractitionerId: f.authorPractitionerId };
      if (accepted) {
        const e = await ctx.emit(QualitySubmissionAccepted, { assessment_id: tid('sba', assessmentId), submission_id: tid('sub', f.submissionId), brief_id: tid('brf', f.briefId), item_id: tid('itm', f.itemId), engagement_id: tid('eng', f.engagementId), accepted_via: calibration ? 'calibration_scored' : 'auto_accept', purpose: f.purpose }, meta);
        if (!e.ok) return e;
      } else {
        const e = await ctx.emit(QualitySubmissionSampled, { assessment_id: tid('sba', assessmentId), submission_id: tid('sub', f.submissionId), brief_id: tid('brf', f.briefId), item_id: tid('itm', f.itemId), engagement_id: tid('eng', f.engagementId), sampling_reason: decision.reason, inclusion_probability_bps: decision.inclusionProbabilityBps }, meta);
        if (!e.ok) return e;
      }
      return ok({ assessmentId, status, sampled: decision.isSampled, reason: decision.reason, keyMissing: decision.keyMissing, houseDefault: policy === null && f.engagementId !== null, existing: false });
    });
  });
}
