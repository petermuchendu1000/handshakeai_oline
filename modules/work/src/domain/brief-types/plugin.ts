/**
 * The brief-type plugin model (15 §2.3): a brief type is data (configuration, content, answers as validated
 * jsonb) plus a renderer plus a validator, so a new type needs no database migration. This file is the contract
 * (§2.3.2) and the engine every seeded plugin is built on: the question-kind library supplies the shapes and
 * rules, a plugin adds its layout constraints (pairwise needs exactly two artefacts, …).
 *
 * `validateSubmission` is deterministic and pure: the same function runs in the browser (pre-submit checklist,
 * W §0.9) and on the server inside the submit transaction (authoritative, I14). The server never trusts a
 * client "valid" flag.
 */
import { z } from 'zod';
import { ANCHOR_KINDS, ARTEFACT_KINDS, artefactWords, contentManifestSchema, type AnchorKind, type ArtefactKind, type ContentManifest } from './content';
import {
  anchorsOf,
  clausesOf,
  comparableOf,
  deriveCriteria,
  isAnswered,
  measureOf,
  partialAnswerSchemaFor,
  questionSchema,
  validateQuestion,
  type MeasureScale,
  type Question,
  type QuestionKind,
  type ValidationIssue,
} from './question-kinds';

export const CAPABILITIES = ['code_runner', 'critic', 'live_chat', 'media_blur', 'reference_answer_tab', 'self_test'] as const;
export type Capability = (typeof CAPABILITIES)[number];

export type PluginPurpose = 'production' | 'qualification' | 'calibration';

/** The configuration every plugin accepts (its `configSchema` narrows the question kinds). */
export const baseConfigSchema = z.object({
  questions: z.array(questionSchema).min(1).max(60),
  /** W-01 first-open strip, written by the Standards Author in plain language. */
  orientation: z.object({ what: z.string().min(1).max(600), why: z.string().min(1).max(600), how: z.string().min(1).max(600) }).optional(),
  /** Two or three lines atop the verdict rail (W-01 layout 4). */
  instructions_summary: z.string().max(1000).optional(),
  /** Attestation copy key and version shown when the configuration requires attestation (C16). */
  attestation_text_key: z.string().regex(/^[a-z0-9_.]+@[0-9]+$/).optional(),
});
export type BriefConfig = z.infer<typeof baseConfigSchema>;
export type Answers = Readonly<Record<string, unknown>>;

export interface Completeness {
  readonly answered: number;
  readonly total: number;
  readonly requiredAnswered: number;
  readonly required: number;
  /** Required questions not yet answered, in configuration order (the "first incomplete" the UI focuses). */
  readonly missing: readonly string[];
}

export interface ValidationContext {
  readonly config: BriefConfig;
  readonly content: ContentManifest;
  /** Pinned Standard version clause IDs (§2.3.2). */
  readonly standard: { readonly versionId: string; readonly clauseIds: ReadonlySet<string> };
  readonly attestationRequired: boolean;
  /** The practitioner ticked the attestation at submit. */
  readonly attested: boolean;
}

export interface Measure {
  readonly question_key: string;
  readonly scale: MeasureScale;
}
export interface ComparableValue {
  readonly question_key: string;
  readonly scale: MeasureScale;
  readonly value: unknown;
}
export interface DerivedValues {
  /** Weighted total of the first criteria question, labelled "computed" in the UI. */
  readonly weightedTotal: number | null;
  readonly maxScale: number | null;
  readonly overallPass: boolean | null;
}

export interface BriefTypePlugin {
  readonly code: string;
  readonly version: `${number}.${number}.${number}`;
  readonly major: number;
  readonly purposes: readonly PluginPurpose[];
  readonly questionKinds: readonly QuestionKind[];
  readonly artefactKinds: readonly ArtefactKind[];
  readonly anchorKinds: readonly AnchorKind[];
  readonly capabilities: readonly Capability[];
  readonly rendererKey: string;
  readonly validatorKey: string;
  readonly configSchema: z.ZodType<BriefConfig>;
  contentSchema(config: BriefConfig): z.ZodType<ContentManifest>;
  answerSchema(config: BriefConfig): z.ZodType<Answers>;
  partialAnswerSchema(config: BriefConfig, questionKey: string): z.ZodType<unknown> | null;
  completeness(config: BriefConfig, answers: Answers): Completeness;
  validateSubmission(ctx: ValidationContext, answers: Answers): ValidationIssue[];
  derive(config: BriefConfig, answers: Answers): DerivedValues;
  mobileOk(config: BriefConfig, content: ContentManifest): boolean;
  measures(config: BriefConfig): Measure[];
  toComparable(config: BriefConfig, answers: Answers): ComparableValue[];
  toExportRecord(ctx: { readonly config: BriefConfig; readonly itemExternalRef: string | null; readonly submissionId: string }, answers: Answers): Record<string, unknown>;
  /** Anchors and clause IDs an answer set cites (`anchor_count`, `clause_citation_ids`). */
  citations(config: BriefConfig, answers: Answers): { anchorCount: number; clauseIds: string[] };
}

export interface PluginSpec {
  readonly code: string;
  readonly version: `${number}.${number}.${number}`;
  readonly questionKinds: readonly QuestionKind[];
  /** Kinds a configuration must contain at least once. */
  readonly requiredKinds: readonly QuestionKind[];
  readonly artefactKinds: readonly ArtefactKind[];
  readonly anchorKinds: readonly AnchorKind[];
  readonly capabilities: readonly Capability[];
  /** Artefacts under judgment: inclusive bounds. */
  readonly artefacts: { readonly min: number; readonly max: number };
  readonly needsBriefCard?: boolean;
  /** D-68 per-item rule; returning false shows the "needs a larger screen" interstitial. */
  mobileOk(config: BriefConfig, content: ContentManifest): boolean;
  /** Type-level rules beyond the question kinds. */
  extraValidate?(ctx: ValidationContext, answers: Answers): ValidationIssue[];
}

function issue(questionKey: string | null, code: string, severity: 'blocking' | 'advice' = 'blocking'): ValidationIssue {
  return { questionKey, code, messageKey: `validation.${code}`, severity };
}

/** Builds a plugin from its spec on top of the question-kind library. */
export function definePlugin(spec: PluginSpec): BriefTypePlugin {
  const major = Number(spec.version.split('.')[0]);
  const configSchema = baseConfigSchema.superRefine((c, ctx) => {
    const keys = new Set<string>();
    for (const q of c.questions) {
      if (keys.has(q.key)) ctx.addIssue({ code: 'custom', message: `duplicate question key ${q.key}`, path: ['questions'] });
      keys.add(q.key);
      if (!spec.questionKinds.includes(q.kind)) ctx.addIssue({ code: 'custom', message: `${q.kind} is not a question kind of ${spec.code}`, path: ['questions'] });
    }
    for (const k of spec.requiredKinds) {
      if (!c.questions.some((q) => q.kind === k)) ctx.addIssue({ code: 'custom', message: `${spec.code} needs a ${k} question`, path: ['questions'] });
    }
  }) as unknown as z.ZodType<BriefConfig>;

  const contentSchema = (config: BriefConfig): z.ZodType<ContentManifest> =>
    contentManifestSchema.superRefine((m, ctx) => {
      if (m.artefacts.length < spec.artefacts.min || m.artefacts.length > spec.artefacts.max) {
        ctx.addIssue({ code: 'custom', message: `${spec.code} takes ${spec.artefacts.min}–${spec.artefacts.max} artefacts`, path: ['artefacts'] });
      }
      const keys = new Set<string>();
      for (const a of m.artefacts) {
        if (!spec.artefactKinds.includes(a.kind)) ctx.addIssue({ code: 'custom', message: `${a.kind} artefacts are not supported by ${spec.code}`, path: ['artefacts'] });
        if (keys.has(a.key)) ctx.addIssue({ code: 'custom', message: `duplicate artefact key ${a.key}`, path: ['artefacts'] });
        keys.add(a.key);
      }
      if (spec.needsBriefCard && m.brief_card === undefined) ctx.addIssue({ code: 'custom', message: `${spec.code} needs a brief card`, path: ['brief_card'] });
      for (const q of config.questions) {
        if (q.kind === 'preference_choice' && q.options.some((o) => !keys.has(o))) ctx.addIssue({ code: 'custom', message: `options of ${q.key} must name artefacts`, path: ['artefacts'] });
        if (q.kind === 'step_ratings' && !m.artefacts.some((a) => a.key === q.artefact && a.kind === 'step_structured')) {
          ctx.addIssue({ code: 'custom', message: `${q.key} needs a step_structured artefact ${q.artefact}`, path: ['artefacts'] });
        }
        if (q.kind === 'markdown_response' && q.mode === 'rewrite' && m.original === undefined) ctx.addIssue({ code: 'custom', message: 'rewrite needs the original', path: ['original'] });
      }
    }) as unknown as z.ZodType<ContentManifest>;

  const questionMapOf = (config: BriefConfig): Map<string, readonly string[]> =>
    new Map(config.questions.map((q) => [q.key, q.kind === 'criteria_scores' ? q.criteria.map((c) => c.key) : []]));

  return {
    code: spec.code,
    version: spec.version,
    major,
    purposes: ['production', 'qualification', 'calibration'],
    questionKinds: spec.questionKinds,
    artefactKinds: spec.artefactKinds,
    anchorKinds: spec.anchorKinds,
    capabilities: spec.capabilities,
    rendererKey: `${spec.code}@${major}`,
    validatorKey: `${spec.code}@${major}`,
    configSchema,
    contentSchema,
    answerSchema(config) {
      // Shapes only; completeness and Standard rules are validateSubmission's (answers may omit optional questions).
      return z
        .record(z.string(), z.unknown())
        .superRefine((answers, ctx) => {
          for (const [key, value] of Object.entries(answers)) {
            const q = config.questions.find((x) => x.key === key);
            if (!q) ctx.addIssue({ code: 'custom', message: `unknown question ${key}`, path: [key] });
            else if (!partialAnswerSchemaFor(q).safeParse(value).success) ctx.addIssue({ code: 'custom', message: `invalid answer to ${key}`, path: [key] });
          }
        }) as unknown as z.ZodType<Answers>;
    },
    partialAnswerSchema(config, questionKey) {
      const q = config.questions.find((x) => x.key === questionKey);
      return q ? partialAnswerSchemaFor(q) : null;
    },
    completeness(config, answers) {
      let answered = 0;
      let requiredAnswered = 0;
      let required = 0;
      const missing: string[] = [];
      for (const q of config.questions) {
        const done = isAnswered(q, answers[q.key]);
        if (done) answered += 1;
        if (q.required) {
          required += 1;
          if (done) requiredAnswered += 1;
          else missing.push(q.key);
        }
      }
      return { answered, total: config.questions.length, requiredAnswered, required, missing };
    },
    validateSubmission(ctx, answers) {
      const out: ValidationIssue[] = [];
      const known = new Set(ctx.config.questions.map((q) => q.key));
      for (const key of Object.keys(answers)) if (!known.has(key)) out.push(issue(key, 'WORK.UNKNOWN_QUESTION'));
      const kctx = { content: ctx.content, clauseIds: ctx.standard.clauseIds, questionMap: questionMapOf(ctx.config), answers, questions: ctx.config.questions };
      for (const q of ctx.config.questions) out.push(...validateQuestion(q, answers[q.key], kctx));
      const hasAttestationQuestion = ctx.config.questions.some((q) => q.kind === 'attestation');
      if (ctx.attestationRequired && !ctx.attested && !hasAttestationQuestion) out.push(issue(null, 'WORK.ATTESTATION_REQUIRED'));
      if (spec.extraValidate) out.push(...spec.extraValidate(ctx, answers));
      return out;
    },
    derive(config, answers) {
      const cq = config.questions.find((q): q is Extract<Question, { kind: 'criteria_scores' }> => q.kind === 'criteria_scores');
      if (!cq) return { weightedTotal: null, maxScale: null, overallPass: null };
      return deriveCriteria(cq, answers[cq.key]);
    },
    mobileOk: (config, content) => spec.mobileOk(config, content),
    measures: (config) => config.questions.map((q) => ({ question_key: q.key, scale: measureOf(q) })),
    toComparable: (config, answers) =>
      config.questions
        .filter((q) => measureOf(q) !== 'none' && answers[q.key] !== undefined)
        .map((q) => ({ question_key: q.key, scale: measureOf(q), value: comparableOf(q, answers[q.key]) })),
    toExportRecord(ctx, answers) {
      return {
        schema: `verdict/${spec.code}@${major}`,
        submission_id: ctx.submissionId,
        item_external_ref: ctx.itemExternalRef,
        answers: Object.fromEntries(ctx.config.questions.filter((q) => q.kind !== 'attestation' && answers[q.key] !== undefined).map((q) => [q.key, answers[q.key]])),
      };
    },
    citations(config, answers) {
      let anchorCount = 0;
      const clauseIds = new Set<string>();
      for (const q of config.questions) {
        anchorCount += anchorsOf(q, answers[q.key]).length;
        for (const c of clausesOf(q, answers[q.key])) clauseIds.add(c);
      }
      return { anchorCount, clauseIds: [...clauseIds].sort() };
    },
  };
}

/** Words of the prose artefacts (D-68 mobile rules). */
export function totalWords(content: ContentManifest): number {
  return content.artefacts.reduce((n, a) => n + artefactWords(a), 0);
}

export { ANCHOR_KINDS, ARTEFACT_KINDS };
