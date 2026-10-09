/**
 * Versioned JSON shapes stored in vetting columns (00 §7.3: every jsonb column has a zod schema and a
 * `<column>_schema_version`). Names follow 12 §2.2: `QualificationCriteriaV1`, `BandSchemeV1`, `CriterionBandsV1`,
 * `AnchorV1`, `InformationRequestV1`, `AssistClaimsV1`, `ApplicationEventFactsV1`, plus the step-template
 * configuration read from `vetting.step_templates` (12 §4.2 item 2).
 */
import { z } from 'zod';

export const criterionKey = z.string().regex(/^[a-z][a-z0-9_]{0,60}$/);
export const bandCode = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const uuid = z.uuid();

/** `qualification_versions.criteria` (12 §2.2): 2–6 criteria, each citing Standard clauses. */
export const QualificationCriterionV1 = z.object({
  key: criterionKey,
  label: z.string().min(1).max(120),
  clause_ids: z.array(uuid).max(20),
  weight_bps: z.number().int().min(0).max(10_000),
});
export const QualificationCriteriaV1 = z.array(QualificationCriterionV1).max(6);
export type QualificationCriterion = z.infer<typeof QualificationCriterionV1>;

/** `score_band_schemes.bands` (D-61): ordered bands, unique codes and ranks. */
export const BandV1 = z.object({
  code: bandCode,
  label: z.string().min(1).max(60),
  rank: z.number().int().min(0).max(100),
  practitioner_label: z.string().min(1).max(60),
});
export const BandSchemeV1 = z.array(BandV1).min(2).max(10);
export type Band = z.infer<typeof BandV1>;

/** `qualification_brief_grades.criterion_bands`: `{criterion_key: band_code}` copied from 16. */
export const CriterionBandsV1 = z.record(criterionKey, bandCode);
export type CriterionBands = z.infer<typeof CriterionBandsV1>;

/** Evidence anchor (as in 16): a span of the practitioner's answer or a workflow step. */
export const AnchorV1 = z.union([
  z.object({ kind: z.literal('span'), field: z.string().max(80).optional(), start: z.number().int().min(0), end: z.number().int().min(0) }),
  z.object({ kind: z.literal('step'), step: z.string().min(1).max(80) }),
]);
export type Anchor = z.infer<typeof AnchorV1>;

/** One named item per information request (12 §5.1 RequestMoreInformation). */
export const INFORMATION_ITEM_KINDS = ['credential', 'document', 'profile_detail', 'work_authorisation', 'identity', 'clarification'] as const;
export const InformationRequestV1 = z.object({
  item_kind: z.enum(INFORMATION_ITEM_KINDS),
  label: z.string().min(3).max(200),
  detail: z.string().max(1000).optional(),
});
export type InformationRequest = z.infer<typeof InformationRequestV1>;

/** AI-assist claims (12 §2.2): every stored claim cites at least one evidence item. */
export const EVIDENCE_REF_TYPES = ['credential', 'qualification_result', 'criterion', 'screening_transcript', 'profile', 'application_step'] as const;
export const EvidenceRefV1 = z.object({ type: z.enum(EVIDENCE_REF_TYPES), id: z.string().min(1).max(80) });
export const AssistClaimV1 = z.object({ text: z.string().min(1).max(600), evidence_refs: z.array(EvidenceRefV1).max(10) });
export const AssistClaimsV1 = z.array(AssistClaimV1).max(40);
export type AssistClaim = z.infer<typeof AssistClaimV1>;

/** Timeline facts: IDs and dates only, never free text (12 §2.2 application_events). */
export const ApplicationEventFactsV1 = z.record(z.string().regex(/^[a-z][a-z0-9_]{0,40}$/), z.union([z.string().max(120), z.number(), z.boolean(), z.null()]));
export type ApplicationEventFacts = z.infer<typeof ApplicationEventFactsV1>;

export const STEP_KINDS = [
  'profile',
  'credentials',
  'availability',
  'identity',
  'work_authorisation',
  'phone',
  'background_check',
  'qualification',
  'screening_conversation',
  'decision',
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export const STEP_GROUPS = ['profile', 'verification', 'qualification', 'decision'] as const;
export type StepGroup = (typeof STEP_GROUPS)[number];

/** One step template (`vetting.step_templates` parameter value, 12 §4.2 item 2). */
export const StepTemplateV1 = z.object({
  group_key: z.enum(STEP_GROUPS),
  position: z.number().int().min(0).max(100),
  estimate_min_seconds: z.number().int().positive(),
  estimate_max_seconds: z.number().int().positive(),
  is_paid: z.boolean(),
});
export const StepTemplatesV1 = z.record(z.enum(STEP_KINDS), StepTemplateV1);
export type StepTemplate = z.infer<typeof StepTemplateV1>;
export type StepTemplates = Partial<Record<StepKind, StepTemplate>>;
