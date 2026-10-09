/**
 * quality.ActivateReviewPolicy (16 §5.1, §3.14; L-06, A-07): a new `active` review-policy version for an engagement,
 * derived from the lab's workflow version (house defaults at MVP) with overrides; the previous version is superseded.
 * The challenge window is the snapshot of `C10.challenge_window_days` at activation (fail closed when unset).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { activePolicy, insertActivePolicy, policyForWorkflowVersion } from '../infra/assessments';
import { isDeliveryLead, staffCan } from '../infra/access';
import { guarded } from '../infra/sql';
import { param, params, qfail } from './common';
import { qualityPorts } from '../runtime';

/** House default issue categories (W-05 example list, 16 §4.10 `possible_ai_substitution`). [decided in build] */
export const HOUSE_ISSUE_CATEGORIES = [
  { key: 'misapplied_clause', label: 'Misapplied clause' },
  { key: 'missing_evidence', label: 'Missing evidence' },
  { key: 'factual_error', label: 'Factual error in reason' },
  { key: 'preference_not_supported', label: 'Preference not supported by reason' },
  { key: 'formatting', label: 'Formatting' },
  { key: 'possible_ai_substitution', label: 'Possible AI substitution' },
] as const;

const bps = z.number().int().min(0).max(10000);

export const policyOverrides = z
  .object({
    sampleRateBps: z.number().int().min(1000).max(10000),
    rampUpFullReviewCount: z.number().int().min(0).max(1000),
    postReleaseFullReviewCount: z.number().int().min(0).max(1000),
    dualAuthorRateBps: bps,
    authorsPerOverlapItem: z.number().int().min(2).max(5),
    refereeDoubleReviewRateBps: bps,
    goldInjectionRateBps: z.number().int().min(0).max(2000),
    goldItemMaxExposures: z.number().int().min(1),
    blindFirst: z.boolean(),
    reworkRoundCap: z.number().int().min(1).max(5),
    issueCategories: z.array(z.object({ key: z.string().regex(/^[a-z0-9_.-]{1,64}$/), label: z.string().min(1).max(120) })).min(1).max(30),
    agreementTargetKind: z.enum(['absolute', 'ceiling_fraction']).nullable(),
    agreementTargetBps: bps.nullable(),
    goldAccuracyTargetBps: bps.nullable(),
    calibrationRoundSize: z.number().int().min(3).max(50),
    calibrationThresholdCount: z.number().int().min(1).max(50),
    reviewLoadCapPerDay: z.number().int().min(1).nullable(),
  })
  .partial();

export const ActivateReviewPolicy = defineCommand({
  name: 'quality.ActivateReviewPolicy',
  input: z.object({
    labOrgId: z.uuid(),
    projectId: z.uuid(),
    engagementId: z.uuid(),
    briefType: z.enum(['pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code']),
    workflowVersionId: z.uuid().nullable().default(null),
    purpose: z.enum(['production', 'pilot']).default('production'),
    overrides: policyOverrides.default({}),
  }),
  output: z.object({ policyId: z.uuid(), versionNo: z.number().int(), alreadyActive: z.boolean() }),
  consequential: false,
  errors: ['QUALITY.POLICY_OUT_OF_RANGE', 'QUALITY.NO_CHALLENGE_PATH', 'PLATFORM.PARAMETER_MISSING'],
  authorize: (actor) => isSystem(actor) || isDeliveryLead(actor),
  handler: async (ctx, input) => {
    if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'quality:read', input.labOrgId))) return qfail('notFound');
    return ctx.asWriter('quality', async (w) => {
      // Idempotency (engagement, workflowVersionId): an identical active version is returned as is.
      const same = await policyForWorkflowVersion(w, input.engagementId, input.workflowVersionId);
      if (same && Object.keys(input.overrides).length === 0) return ok({ policyId: same.id, versionNo: same.versionNo, alreadyActive: true });
      const d = await params(ctx, [
        'quality.default_sample_rate_bps', 'quality.ramp_up_full_review_count', 'quality.post_release_full_review_count',
        'quality.default_dual_author_rate_bps', 'quality.default_authors_per_overlap_item', 'quality.default_referee_double_review_rate_bps',
        'quality.default_gold_injection_rate_bps', 'quality.default_gold_item_max_exposures', 'quality.rework_cap_rounds',
        'quality.default_calibration_round_size', 'quality.default_calibration_threshold_count',
      ] as const);
      if (!d.ok) return d;
      const window = await param(ctx, 'C10.challenge_window_days');
      if (!window.ok) return window;
      if (!(window.value >= 1 && window.value <= 60)) return qfail('noChallengePath', { challengeWindowDays: window.value });
      const pilot = input.purpose === 'pilot';
      const o = input.overrides;
      const policy = {
        labOrgId: input.labOrgId,
        projectId: input.projectId,
        engagementId: input.engagementId,
        sourceWorkflowVersionId: input.workflowVersionId,
        sampleRateBps: o.sampleRateBps ?? (pilot ? 10000 : d.value['quality.default_sample_rate_bps']),
        rampUpFullReviewCount: o.rampUpFullReviewCount ?? d.value['quality.ramp_up_full_review_count'],
        postReleaseFullReviewCount: o.postReleaseFullReviewCount ?? d.value['quality.post_release_full_review_count'],
        dualAuthorRateBps: o.dualAuthorRateBps ?? (pilot ? 10000 : d.value['quality.default_dual_author_rate_bps']),
        authorsPerOverlapItem: o.authorsPerOverlapItem ?? (pilot ? 3 : d.value['quality.default_authors_per_overlap_item']),
        refereeDoubleReviewRateBps: o.refereeDoubleReviewRateBps ?? d.value['quality.default_referee_double_review_rate_bps'],
        goldInjectionRateBps: o.goldInjectionRateBps ?? d.value['quality.default_gold_injection_rate_bps'],
        goldItemMaxExposures: o.goldItemMaxExposures ?? d.value['quality.default_gold_item_max_exposures'],
        // D-62 house default: blind-first on for pairwise and ranked.
        blindFirst: o.blindFirst ?? (input.briefType === 'pairwise' || input.briefType === 'ranked'),
        reworkRoundCap: o.reworkRoundCap ?? d.value['quality.rework_cap_rounds'],
        challengeWindowDays: window.value,
        issueCategories: o.issueCategories ?? [...HOUSE_ISSUE_CATEGORIES],
        agreementTargetKind: o.agreementTargetKind ?? null,
        agreementTargetBps: o.agreementTargetBps ?? null,
        goldAccuracyTargetBps: o.goldAccuracyTargetBps ?? null,
        calibrationRoundSize: o.calibrationRoundSize ?? d.value['quality.default_calibration_round_size'],
        calibrationThresholdCount: o.calibrationThresholdCount ?? d.value['quality.default_calibration_threshold_count'],
        reviewLoadCapPerDay: o.reviewLoadCapPerDay ?? null,
        samplingKeyVersion: qualityPorts().samplingKeys.currentVersion() ?? 1,
      };
      if (policy.calibrationThresholdCount > policy.calibrationRoundSize || (policy.agreementTargetKind === null) !== (policy.agreementTargetBps === null)) {
        return qfail('policyOutOfRange');
      }
      if (pilot && (policy.dualAuthorRateBps !== 10000 || policy.authorsPerOverlapItem < 3)) return qfail('policyOutOfRange', { rule: 'pilot_overlap' });
      return guarded(w, async (sql) => {
        const created = await insertActivePolicy(sql, policy, ctx.now);
        await ctx.recordAudit({ action: 'config_change', objectType: 'review_policy', objectId: created.id, labOrgId: input.labOrgId, projectId: input.projectId, details: { version_no: created.versionNo, superseded: created.supersededId ?? null } });
        return ok({ policyId: created.id, versionNo: created.versionNo, alreadyActive: false });
      });
    });
  },
});

export { activePolicy };
