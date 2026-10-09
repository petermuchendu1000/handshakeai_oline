/**
 * The L-02 scoping wizard (13 §2.2 `project_scopes`, `project_scope_steps`, §3.3, §4.2): answer schemas per step
 * (`ScopeStepAnswers.<step_key>` v1), step completeness, the submit checklist and the scope status machine. Pure.
 */
import { z } from 'zod';
import { SCOPE_STEP_KEYS, sectorLabelSchema, type ScopeStatus, type ScopeStepKey } from './enums';

export const SCOPE_ANSWERS_SCHEMA_VERSION = 1;

export const DATA_PURPOSES = ['sft', 'preference', 'evaluation', 'rubric_authoring', 'rl_environments', 'red_teaming'] as const;
/** Harmful-content categories that make briefs Protected Assignments (C14 note in L-02). */
export const HARMFUL_CONTENT_CATEGORIES = ['red_teaming', 'violent_content', 'self_harm', 'sexual_content_classifiers', 'extremism', 'other_harmful'] as const;

const text = (max: number) => z.string().trim().max(max);

/** Each step's answers. Every field is optional while drafting; completeness is checked separately. */
export const scopeStepSchemas = {
  objective: z
    .object({
      dataPurpose: z.enum(DATA_PURPOSES).optional(),
      targetBehaviour: text(4000).optional(),
      recurrence: z.enum(['recurring', 'one_off']).optional(),
      sectorDisclosure: sectorLabelSchema.optional(),
    })
    .strict(),
  brief_types: z
    .object({
      briefTypeCodes: z.array(z.string().regex(/^[a-z_]{2,40}$/)).max(10).optional(),
      customDescription: text(4000).optional(),
    })
    .strict(),
  fields_credentials: z
    .object({
      fieldIds: z.array(z.uuid()).max(30).optional(),
      credentialRequirements: z.array(z.object({ fieldId: z.uuid(), requirement: text(300).min(1) })).max(60).optional(),
      minYearsInPractice: z.number().int().min(0).max(60).optional(),
      currentPracticeRequired: z.boolean().optional(),
      languages: z.array(z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/)).max(20).optional(),
    })
    .strict(),
  volume_timeline: z
    .object({
      itemsTotal: z.number().int().min(1).max(10_000_000).optional(),
      itemsPerWeek: z.number().int().min(1).max(1_000_000).optional(),
      startOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      deadlineOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      rampPreference: z.enum(['steady', 'fast', 'slow']).optional(),
      recruitNewPanel: z.boolean().optional(),
    })
    .strict(),
  quality_targets: z
    .object({
      agreementTargetBps: z.number().int().min(0).max(10000).optional(),
      referenceVerdicts: z.enum(['lab_provides', 'build_in_pilot', 'none']).optional(),
      reviewDepthBps: z.number().int().min(1000).max(10000).optional(),
      dualAuthoringBps: z.number().int().min(0).max(10000).optional(),
      authenticityLevel: z.enum(['standard', 'strict']).optional(),
      harmfulContentCategories: z.array(z.enum(HARMFUL_CONTENT_CATEGORIES)).max(HARMFUL_CONTENT_CATEGORIES.length).optional(),
      protectedNoteAcknowledged: z.boolean().optional(),
    })
    .strict(),
  security_tier: z
    .object({
      // `isolated` is rejected by the domain until v2 (00 §4, 13 §2.2 security_tier).
      tier: z.enum(['standard', 'restricted']).optional(),
      retentionDays: z.number().int().min(1).max(3650).optional(),
      dataRegion: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
      exampleUploadFileIds: z.array(z.uuid()).max(20).optional(),
    })
    .strict(),
} as const satisfies Record<ScopeStepKey, z.ZodType>;

export type ScopeAnswers = { [K in ScopeStepKey]: z.infer<(typeof scopeStepSchemas)[K]> };

export type MissingItem = `${ScopeStepKey}.${string}`;

/** What is still missing for a step to count as complete (empty = complete). */
export function missingForStep<K extends ScopeStepKey>(key: K, answers: ScopeAnswers[K]): MissingItem[] {
  const missing: string[] = [];
  switch (key) {
    case 'objective': {
      const a = answers as ScopeAnswers['objective'];
      if (!a.dataPurpose) missing.push('dataPurpose');
      if (!a.targetBehaviour || a.targetBehaviour.length === 0) missing.push('targetBehaviour');
      if (!a.recurrence) missing.push('recurrence');
      if (!a.sectorDisclosure) missing.push('sectorDisclosure');
      break;
    }
    case 'brief_types': {
      const a = answers as ScopeAnswers['brief_types'];
      if (!a.briefTypeCodes || a.briefTypeCodes.length === 0) missing.push('briefTypeCodes');
      break;
    }
    case 'fields_credentials': {
      const a = answers as ScopeAnswers['fields_credentials'];
      if (!a.fieldIds || a.fieldIds.length === 0) missing.push('fieldIds');
      break;
    }
    case 'volume_timeline': {
      const a = answers as ScopeAnswers['volume_timeline'];
      if (a.itemsTotal === undefined && a.itemsPerWeek === undefined) missing.push('volume');
      if (!a.startOn) missing.push('startOn');
      if (a.startOn && a.deadlineOn && a.deadlineOn < a.startOn) missing.push('deadlineOn');
      break;
    }
    case 'quality_targets': {
      const a = answers as ScopeAnswers['quality_targets'];
      if (!a.referenceVerdicts) missing.push('referenceVerdicts');
      if (a.reviewDepthBps === undefined) missing.push('reviewDepthBps');
      // C14: harmful-content categories carry the Protected Assignments note acknowledgement (13 §3.3).
      if ((a.harmfulContentCategories?.length ?? 0) > 0 && a.protectedNoteAcknowledged !== true) missing.push('protectedNoteAcknowledged');
      break;
    }
    case 'security_tier': {
      const a = answers as ScopeAnswers['security_tier'];
      if (!a.tier) missing.push('tier');
      break;
    }
  }
  return missing.map((m) => `${key}.${m}` as MissingItem);
}

/** Example uploads are refused until the DPA is accepted (L-02 Q2, `LABS.DPA_REQUIRED`). */
export function stepNeedsDpa<K extends ScopeStepKey>(key: K, answers: ScopeAnswers[K]): boolean {
  return key === 'security_tier' && ((answers as ScopeAnswers['security_tier']).exampleUploadFileIds?.length ?? 0) > 0;
}

/** Completion in basis points over the six answer steps (the rail percentage). */
export function completionBps(complete: readonly boolean[]): number {
  if (complete.length === 0) return 0;
  return Math.round((complete.filter(Boolean).length * 10000) / SCOPE_STEP_KEYS.length);
}

/** The resume point: the first incomplete step, or `review` when all are complete. */
export function resumeStep(completeByStep: Readonly<Partial<Record<ScopeStepKey, boolean>>>): ScopeStepKey | 'review' {
  for (const key of SCOPE_STEP_KEYS) if (!completeByStep[key]) return key;
  return 'review';
}

export function scopeIsEditable(status: ScopeStatus): boolean {
  return status === 'draft' || status === 'returned';
}

export function scopeCanSubmit(status: ScopeStatus): boolean {
  return status === 'draft' || status === 'returned';
}

export function scopeCanBeReturned(status: ScopeStatus): boolean {
  return status === 'submitted' || status === 'in_review';
}

export function scopeCanBeAccepted(status: ScopeStatus): boolean {
  return status === 'submitted' || status === 'in_review';
}

/** Advisories, never errors (13 §4.2 item 3): target above the ceiling, pool below volume, harmful content. */
export type ScopeAdvisory = 'target_above_ceiling' | 'pool_below_need' | 'protected_assignments';

export function scopeAdvisories(input: {
  agreementTargetBps: number | null;
  ceilingBps: number | null;
  poolAvailable: number | null;
  practitionersNeeded: number | null;
  harmfulCategories: number;
}): ScopeAdvisory[] {
  const out: ScopeAdvisory[] = [];
  if (input.agreementTargetBps !== null && input.ceilingBps !== null && input.agreementTargetBps > input.ceilingBps) out.push('target_above_ceiling');
  if (input.poolAvailable !== null && input.practitionersNeeded !== null && input.poolAvailable < input.practitionersNeeded) out.push('pool_below_need');
  if (input.harmfulCategories > 0) out.push('protected_assignments');
  return out;
}
