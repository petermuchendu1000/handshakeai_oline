/**
 * The seeded brief-type plugins (15 §2.3.7) and the registry the server validator and the workspace renderer
 * resolve by key. `03` codes are canonical in schema and code; UI labels follow the lexicon ("Standard grading",
 * never "rubric") through the `brief_type.<code>` catalogue keys.
 *
 * Registry sync (`work.SyncBriefTypeRegistry`, R-143) exports each plugin's schemas to JSON Schema and hashes them
 * (`plugin_sha256`); a registered version whose hash changes fails the release preflight (I15).
 */
import { z } from 'zod';
import { canonicalJson, sha256Hex } from '../jcs';
import { ANCHOR_KINDS, contentManifestSchema } from './content';
import { definePlugin, totalWords, type BriefConfig, type BriefTypePlugin, type ValidationContext } from './plugin';
import { questionSchema, type ValidationIssue } from './question-kinds';

const TEXTUAL = ['prose', 'markdown', 'conversation', 'code'] as const;
const MEDIA = ['image', 'audio', 'video'] as const;

/** D-68 / Q-13 Mobile OK rules: pairwise text ≤ 400 words or an audio pair; rubric_grade ≤ 6 criteria, ≤ 600 words. */
const PAIRWISE_MOBILE_MAX_WORDS = 400;
const GRADE_MOBILE_MAX_WORDS = 600;
const GRADE_MOBILE_MAX_CRITERIA = 6;

export const pairwise = definePlugin({
  code: 'pairwise',
  version: '1.0.0',
  questionKinds: ['preference_choice', 'preference_strength', 'dimension_ratings', 'free_text', 'flags', 'confidence', 'attestation'],
  requiredKinds: ['preference_choice'],
  artefactKinds: [...TEXTUAL, ...MEDIA],
  anchorKinds: ['span', 'turn', 'line_range', 'region', 'time_range', 'answer'],
  capabilities: ['media_blur'],
  artefacts: { min: 2, max: 2 },
  mobileOk: (_c, content) =>
    content.artefacts.every((a) => a.kind === 'audio') ||
    (content.artefacts.every((a) => a.kind === 'prose' || a.kind === 'markdown' || a.kind === 'conversation') && totalWords(content) <= PAIRWISE_MOBILE_MAX_WORDS * 2),
});

export const ranked = definePlugin({
  code: 'ranked',
  version: '1.0.0',
  questionKinds: ['rank_order', 'dimension_ratings', 'free_text', 'flags', 'confidence', 'attestation'],
  requiredKinds: ['rank_order'],
  artefactKinds: [...TEXTUAL, ...MEDIA],
  anchorKinds: ['span', 'turn', 'line_range', 'region', 'time_range', 'answer'],
  capabilities: ['media_blur'],
  artefacts: { min: 3, max: 26 },
  mobileOk: () => false,
});

export const rubricGrade = definePlugin({
  code: 'rubric_grade',
  version: '1.0.0',
  questionKinds: ['criteria_scores', 'step_ratings', 'overall_pass', 'free_text', 'flags', 'confidence', 'attestation'],
  requiredKinds: ['criteria_scores'],
  artefactKinds: ['prose', 'markdown', 'conversation', 'code', 'image', 'audio', 'video', 'document', 'step_structured'],
  anchorKinds: ['span', 'turn', 'line_range', 'region', 'time_range', 'page', 'step', 'criterion', 'answer'],
  capabilities: ['reference_answer_tab', 'media_blur'],
  artefacts: { min: 1, max: 1 },
  mobileOk: (config: BriefConfig, content) => {
    const criteria = config.questions.reduce((n, q) => n + (q.kind === 'criteria_scores' ? q.criteria.length : 0), 0);
    const textual = content.artefacts.every((a) => a.kind === 'prose' || a.kind === 'markdown');
    return textual && criteria <= GRADE_MOBILE_MAX_CRITERIA && totalWords(content) <= GRADE_MOBILE_MAX_WORDS;
  },
});

export const rubricAuthor = definePlugin({
  code: 'rubric_author',
  version: '1.0.0',
  questionKinds: ['criteria_builder', 'free_text', 'attestation'],
  requiredKinds: ['criteria_builder'],
  artefactKinds: ['prose', 'markdown', 'conversation'],
  anchorKinds: ['span', 'answer'],
  capabilities: ['self_test'],
  artefacts: { min: 0, max: 3 },
  mobileOk: () => false,
});

function requireAttestation(ctx: ValidationContext): ValidationIssue[] {
  // C16: reference responses and code are attested; the attestation question carries it when configured.
  const question = ctx.config.questions.find((q) => q.kind === 'attestation');
  return question === undefined && !ctx.attested ? [{ questionKey: null, code: 'WORK.ATTESTATION_REQUIRED', messageKey: 'validation.WORK.ATTESTATION_REQUIRED', severity: 'blocking' }] : [];
}

export const referenceResponse = definePlugin({
  code: 'reference_response',
  version: '1.0.0',
  questionKinds: ['markdown_response', 'free_text', 'attestation'],
  requiredKinds: ['markdown_response'],
  artefactKinds: ['prose', 'markdown', 'conversation'],
  anchorKinds: ['span', 'answer'],
  capabilities: ['critic'],
  artefacts: { min: 0, max: 3 },
  needsBriefCard: true,
  mobileOk: (config) => config.questions.every((q) => q.kind !== 'markdown_response' || (q.mode === 'response' && (q.max_words ?? Infinity) <= 150)),
  extraValidate: (ctx) => requireAttestation(ctx),
});

export const code = definePlugin({
  code: 'code',
  version: '1.0.0',
  questionKinds: ['code_response', 'free_text', 'attestation'],
  requiredKinds: ['code_response'],
  artefactKinds: ['code', 'markdown', 'prose'],
  anchorKinds: ['line_range', 'span', 'answer'],
  capabilities: ['code_runner', 'critic'],
  artefacts: { min: 0, max: 6 },
  needsBriefCard: true,
  mobileOk: () => false,
  extraValidate: (ctx) => requireAttestation(ctx),
});

export const composite = definePlugin({
  code: 'composite',
  version: '1.0.0',
  questionKinds: [
    'preference_choice',
    'preference_strength',
    'rank_order',
    'dimension_ratings',
    'criteria_scores',
    'step_ratings',
    'criteria_builder',
    'free_text',
    'flags',
    'confidence',
    'overall_pass',
    'markdown_response',
    'code_response',
    'attestation',
  ],
  requiredKinds: [],
  artefactKinds: ['prose', 'markdown', 'conversation', 'code', 'image', 'audio', 'video', 'document', 'step_structured'],
  anchorKinds: [...ANCHOR_KINDS],
  capabilities: ['media_blur'],
  artefacts: { min: 0, max: 26 },
  mobileOk: () => false,
});

/** Every shipped plugin version (old majors stay here read-only while any submission references them). */
export const PLUGINS: readonly BriefTypePlugin[] = [pairwise, ranked, rubricGrade, rubricAuthor, referenceResponse, code, composite];

const byKey = new Map(PLUGINS.map((p) => [p.validatorKey, p]));

/** Resolves a pinned `validator_key` / `renderer_key` (`pairwise@1`); null when this release cannot (RENDERER_UNRESOLVED). */
export function pluginByKey(key: string): BriefTypePlugin | null {
  return byKey.get(key) ?? null;
}

export function pluginFor(code: string, major: number): BriefTypePlugin | null {
  return pluginByKey(`${code}@${major}`);
}

export interface RegistryEntry {
  readonly code: string;
  readonly version: string;
  readonly pluginSha256: string;
  readonly contentSchema: Record<string, unknown>;
  readonly configSchema: Record<string, unknown>;
  readonly answerSchema: Record<string, unknown>;
  readonly measures: Record<string, unknown>;
  readonly questionKinds: readonly string[];
  readonly artefactKinds: readonly string[];
  readonly anchorKinds: readonly string[];
  readonly capabilities: readonly string[];
  readonly rendererKey: string;
  readonly validatorKey: string;
}

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
}

/**
 * The registry row of a plugin (§2.2 work.brief_type_versions): JSON Schemas exported from the zod schemas, the
 * measures per question kind, and SHA-256 over the canonical JSON of all of it (plugin_sha256).
 */
export async function registryEntry(p: BriefTypePlugin): Promise<RegistryEntry> {
  const configSchema = jsonSchema(p.configSchema as unknown as z.ZodType);
  const contentSchema = jsonSchema(contentManifestSchema);
  const answerSchema = jsonSchema(z.record(z.string(), z.unknown()).describe(`answers keyed by question key; per-kind shapes in question schema`));
  const measures = { per_question_kind: Object.fromEntries(p.questionKinds.map((k) => [k, measureFor(k)])), question_schema: jsonSchema(questionSchema) };
  const body = {
    code: p.code,
    version: p.version,
    content_schema: contentSchema,
    config_schema: configSchema,
    answer_schema: answerSchema,
    measures,
    question_kinds: p.questionKinds,
    artefact_kinds: p.artefactKinds,
    anchor_kinds: p.anchorKinds,
    capabilities: p.capabilities,
    renderer_key: p.rendererKey,
    validator_key: p.validatorKey,
  };
  return {
    code: p.code,
    version: p.version,
    pluginSha256: await sha256Hex(canonicalJson(body)),
    contentSchema,
    configSchema,
    answerSchema,
    measures,
    questionKinds: p.questionKinds,
    artefactKinds: p.artefactKinds,
    anchorKinds: p.anchorKinds,
    capabilities: p.capabilities,
    rendererKey: p.rendererKey,
    validatorKey: p.validatorKey,
  };
}

function measureFor(kind: string): string {
  switch (kind) {
    case 'preference_choice':
    case 'overall_pass':
      return 'nominal';
    case 'preference_strength':
    case 'dimension_ratings':
    case 'step_ratings':
    case 'confidence':
      return 'ordinal';
    case 'criteria_scores':
      return 'interval';
    case 'rank_order':
      return 'ranking';
    case 'flags':
      return 'set';
    default:
      return 'none';
  }
}
