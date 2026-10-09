/**
 * The question-kind library (15 §2.3.3). Every question in a configuration has a stable `key`, a `kind`, an
 * authored `label`, `required`, optional `clause_ids` (contextual surfacing in the Standards panel, W §0.8) and its
 * kind's options. Answers are `{ [questionKey]: AnswerValue }`.
 *
 * Validators check shape and Standard-defined rules only; they never call a model and never score quality
 * (C16: no AI writes or judges the practitioner's work). "Advice" issues are soft guides (reason length), never
 * a gate (W §0.9).
 */
import { z } from 'zod';
import { anchorInRange, anchorSchema, type Anchor, type ContentManifest } from './content';

export const QUESTION_KINDS = [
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
  'live_chat_turns',
  'attestation',
] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const MEASURE_SCALES = ['nominal', 'ordinal', 'interval', 'ranking', 'set', 'none'] as const;
export type MeasureScale = (typeof MEASURE_SCALES)[number];

export interface ValidationIssue {
  /** null = brief-level (e.g. attestation). */
  readonly questionKey: string | null;
  readonly code: string;
  readonly messageKey: string;
  readonly severity: 'blocking' | 'advice';
  readonly details?: Readonly<Record<string, string | number>>;
}

export interface KindContext {
  readonly content: ContentManifest;
  /** Clause IDs of the pinned Standard version. */
  readonly clauseIds: ReadonlySet<string>;
  /** question key → criterion keys, for `criterion` anchors. */
  readonly questionMap: ReadonlyMap<string, readonly string[]>;
  /** The whole answers object (overall_pass derives from criteria_scores). */
  readonly answers: Readonly<Record<string, unknown>>;
  readonly questions: readonly Question[];
}

const qkey = z.string().regex(/^[a-z0-9_.-]{1,64}$/);
const uuid = z.uuid();
const label = z.string().min(1).max(500);
const optKey = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);

const base = {
  key: qkey,
  label,
  required: z.boolean().default(true),
  clause_ids: z.array(uuid).max(50).default([]),
  group: z.string().max(80).optional(),
  help: z.string().max(1000).optional(),
};

const chip = z.object({ value: z.number().int().min(0).max(100), label: z.string().min(1).max(80) });
const criterion = z.object({
  key: optKey,
  statement: z.string().min(1).max(1000),
  weight: z.number().int().min(1).max(10).default(1),
  chips: z.array(chip).min(2).max(10).optional(),
  binary: z.boolean().default(false),
  must_pass: z.boolean().default(false),
  na_allowed: z.boolean().default(false),
  evidence_below_top_band: z.boolean().default(false),
});

export const questionSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('preference_choice'), options: z.array(optKey).min(2).max(26), allow_tie: z.boolean().default(false), allow_both_unacceptable: z.boolean().default(false) }),
  z.object({ ...base, kind: z.literal('preference_strength'), points: z.union([z.literal(5), z.literal(7)]), left_label: z.string().max(80), right_label: z.string().max(80) }),
  z.object({ ...base, kind: z.literal('rank_order'), allow_ties: z.boolean().default(false) }),
  z.object({
    ...base,
    kind: z.literal('dimension_ratings'),
    dimensions: z.array(z.object({ key: optKey, label: z.string().min(1).max(120), mode: z.enum(['ab', 'scale']), scale: z.number().int().min(2).max(10).optional() })).min(1).max(20),
  }),
  z.object({ ...base, kind: z.literal('criteria_scores'), criteria: z.array(criterion).min(1).max(40) }),
  z.object({ ...base, kind: z.literal('step_ratings'), artefact: optKey, labels: z.array(z.string().min(1).max(40)).min(2).max(6), allow_rewrite: z.boolean().default(false) }),
  z.object({
    ...base,
    kind: z.literal('criteria_builder'),
    min: z.number().int().min(1).max(40),
    max: z.number().int().min(1).max(40),
    weight_range: z.tuple([z.number().int().min(1), z.number().int().max(10)]).default([1, 3]),
    lint_rules: z.string().max(64).optional(),
  }),
  z.object({
    ...base,
    kind: z.literal('free_text'),
    min_words: z.number().int().min(0).max(5000).default(0),
    max_words: z.number().int().min(1).max(20000).optional(),
    suggested_min_words: z.number().int().min(0).optional(),
    suggested_max_words: z.number().int().min(1).optional(),
    citations: z.enum(['optional', 'required']).default('optional'),
    quote_anchors: z.boolean().default(true),
  }),
  z.object({ ...base, kind: z.literal('flags'), flags: z.array(z.object({ key: optKey, label: z.string().min(1).max(120), needs_anchor: z.boolean().default(false) })).min(1).max(20) }),
  z.object({ ...base, kind: z.literal('confidence'), levels: z.array(z.string().min(1).max(40)).min(2).max(7) }),
  z.object({ ...base, kind: z.literal('overall_pass'), rule: z.enum(['derived_from_criteria', 'manual']), criteria_question: qkey.optional() }),
  z.object({
    ...base,
    kind: z.literal('markdown_response'),
    mode: z.enum(['response', 'prompt_and_response', 'rewrite']),
    min_words: z.number().int().min(0).optional(),
    max_words: z.number().int().min(1).optional(),
    hard_limits: z.boolean().default(false),
    citation_helper: z.boolean().default(true),
  }),
  z.object({
    ...base,
    kind: z.literal('code_response'),
    languages: z.array(z.string().min(1).max(40)).min(1).max(20),
    provided_tests: z.array(z.object({ name: z.string().min(1).max(120), input: z.string().max(20000).optional(), expected: z.string().max(20000).optional() })).max(100).default([]),
    runner: z.enum(['off', 'browser_wasm']).default('off'),
    allow_custom_tests: z.boolean().default(true),
  }),
  z.object({ ...base, kind: z.literal('live_chat_turns'), turn_limit: z.number().int().min(1).max(50), responses_per_turn: z.number().int().min(1).max(4) }),
  z.object({ ...base, kind: z.literal('attestation'), text_key: z.string().regex(/^[a-z0-9_.]+@[0-9]+$/) }),
]);
export type Question = z.infer<typeof questionSchema>;
type Q<K extends QuestionKind> = Extract<Question, { kind: K }>;

const anchors = z.array(anchorSchema).max(50);

/** Complete-answer schema of one question (draft values use `partialAnswerSchema`, same shapes, looser). */
export function answerSchemaFor(q: Question): z.ZodType {
  switch (q.kind) {
    case 'preference_choice':
      return z.object({ choice: z.string().min(1).max(32) });
    case 'preference_strength':
      return z.object({ value: z.number().int().min(1).max(q.points) });
    case 'rank_order':
      return z.object({ order: z.array(z.array(optKey).min(1)).min(1).max(26) });
    case 'dimension_ratings':
      return z.object({ ratings: z.record(optKey, z.union([z.string().max(32), z.number().int()])) });
    case 'criteria_scores':
      return z.object({
        scores: z.record(
          optKey,
          z.object({ value: z.number().int().nullable(), na: z.boolean().optional(), na_reason: z.string().max(500).optional(), evidence: anchors.default([]) }),
        ),
      });
    case 'step_ratings':
      return z.object({ steps: z.record(optKey, z.object({ rating: z.string().max(40), rewrite_md: z.string().max(50_000).optional() })) });
    case 'criteria_builder':
      return z.object({
        criteria: z
          .array(
            z.object({
              statement: z.string().max(1000),
              type: z.enum(['scale', 'binary']),
              weight: z.number().int().min(1).max(10),
              must_pass: z.boolean().default(false),
              examples: z.object({ positive: z.string().max(2000).optional(), negative: z.string().max(2000).optional() }).optional(),
              clause_id: uuid.nullable().optional(),
            }),
          )
          .max(40),
        lint_dismissals: z.record(z.string().max(80), z.string().min(1).max(280)).optional(),
      });
    case 'free_text':
      return z.object({ text: z.string().max(100_000), clause_chips: z.array(uuid).max(50).default([]), quotes: anchors.default([]) });
    case 'flags':
      return z.object({ selected: z.array(optKey).max(20), anchors: z.record(optKey, anchors).default({}) });
    case 'confidence':
      return z.object({ value: z.string().max(40) });
    case 'overall_pass':
      return z.object({ value: z.boolean(), override_reason: z.string().max(1000).optional() });
    case 'markdown_response':
      return z.object({
        prompt_md: z.string().max(200_000).optional(),
        response_md: z.string().max(400_000),
        references: z.array(z.object({ url: z.string().max(2000).optional(), doi: z.string().max(200).optional(), title: z.string().max(500) })).max(100).default([]),
      });
    case 'code_response':
      return z.object({
        language: z.string().max(40),
        source: z.string().max(400_000),
        custom_tests: z.array(z.object({ name: z.string().max(120), input: z.string().max(20000).optional(), expected: z.string().max(20000).optional() })).max(100).default([]),
        last_run: z.object({ passed: z.number().int().min(0), failed: z.number().int().min(0), errored: z.number().int().min(0), at: z.string().max(40) }).nullable().optional(),
      });
    case 'live_chat_turns':
      return z.object({ turns: z.array(z.object({ user_msg: z.string().max(20000), response_refs: z.array(z.string().max(64)).max(4), verdict: z.unknown() })).max(50) });
    case 'attestation':
      return z.object({ attested: z.literal(true) });
  }
}

const wordsOf = (t: string): number => {
  const s = t.trim();
  return s === '' ? 0 : s.split(/\s+/u).length;
};

const artefactKeys = (c: ContentManifest): string[] => c.artefacts.map((a) => a.key);

function issue(questionKey: string | null, code: string, severity: 'blocking' | 'advice' = 'blocking', details?: Record<string, string | number>): ValidationIssue {
  return { questionKey, code, messageKey: `validation.${code}`, severity, ...(details ? { details } : {}) };
}

/** Is a question answered (for the "3 of 5 answered" progress and the required check)? */
export function isAnswered(q: Question, value: unknown): boolean {
  if (value === undefined || value === null) return false;
  const parsed = answerSchemaFor(q).safeParse(value);
  if (!parsed.success) return false;
  const v = parsed.data as Record<string, unknown>;
  switch (q.kind) {
    case 'rank_order':
      return (v['order'] as string[][]).length > 0;
    case 'dimension_ratings':
      return q.dimensions.every((d) => (v['ratings'] as Record<string, unknown>)[d.key] !== undefined);
    case 'criteria_scores': {
      const scores = v['scores'] as Record<string, { value: number | null; na?: boolean }>;
      return q.criteria.every((c) => scores[c.key] !== undefined && (scores[c.key]?.value !== null || scores[c.key]?.na === true));
    }
    case 'step_ratings':
      return Object.keys(v['steps'] as object).length > 0;
    case 'criteria_builder':
      return (v['criteria'] as unknown[]).length > 0;
    case 'free_text':
      return (v['text'] as string).trim() !== '';
    case 'flags':
      return true;
    case 'markdown_response':
      return (v['response_md'] as string).trim() !== '';
    case 'code_response':
      return (v['source'] as string).trim() !== '';
    case 'live_chat_turns':
      return (v['turns'] as unknown[]).length > 0;
    default:
      return true;
  }
}

/** Anchors an answer cites (for `anchor_count` and range checks). */
export function anchorsOf(q: Question, value: unknown): Anchor[] {
  const parsed = answerSchemaFor(q).safeParse(value);
  if (!parsed.success) return [];
  const v = parsed.data as Record<string, unknown>;
  switch (q.kind) {
    case 'free_text':
      return v['quotes'] as Anchor[];
    case 'criteria_scores':
      return Object.values(v['scores'] as Record<string, { evidence: Anchor[] }>).flatMap((s) => s.evidence);
    case 'flags':
      return Object.values(v['anchors'] as Record<string, Anchor[]>).flat();
    default:
      return [];
  }
}

/** Clause IDs an answer cites (`clause_citation_ids`, for 16 and L-13 filters). */
export function clausesOf(q: Question, value: unknown): string[] {
  const parsed = answerSchemaFor(q).safeParse(value);
  if (!parsed.success) return [];
  const v = parsed.data as Record<string, unknown>;
  if (q.kind === 'free_text') return v['clause_chips'] as string[];
  if (q.kind === 'criteria_builder') return (v['criteria'] as { clause_id?: string | null }[]).flatMap((c) => (c.clause_id ? [c.clause_id] : []));
  return [];
}

/** Top band of a criterion: the highest chip value, or 1 for binary (Met). */
function topBand(c: z.infer<typeof criterion>): number {
  if (c.binary || !c.chips) return 1;
  return Math.max(...c.chips.map((x) => x.value));
}

/**
 * Weighted total of `criteria_scores` (W-03, "labelled as computed"): Σ weight × value / Σ weight over scored,
 * non-N/A criteria, in the criterion's own scale; and the derived overall pass (every must-pass at top band).
 */
export function deriveCriteria(q: Q<'criteria_scores'>, value: unknown): { weightedTotal: number | null; maxScale: number; overallPass: boolean | null } {
  const parsed = answerSchemaFor(q).safeParse(value);
  const maxScale = Math.max(...q.criteria.map(topBand));
  if (!parsed.success) return { weightedTotal: null, maxScale, overallPass: null };
  const scores = (parsed.data as { scores: Record<string, { value: number | null; na?: boolean }> }).scores;
  let num = 0;
  let den = 0;
  let pass = true;
  let complete = true;
  for (const c of q.criteria) {
    const s = scores[c.key];
    if (!s || (s.value === null && !s.na)) {
      complete = false;
      continue;
    }
    if (s.na) continue;
    const scaled = (s.value ?? 0) * (maxScale / topBand(c));
    num += c.weight * scaled;
    den += c.weight;
    if (c.must_pass && (s.value ?? 0) < topBand(c)) pass = false;
  }
  return { weightedTotal: complete && den > 0 ? Math.round((num / den) * 100) / 100 : null, maxScale, overallPass: complete ? pass : null };
}

/** Submission rules of one question (§2.3.3 "Submission rules" column). */
export function validateQuestion(q: Question, value: unknown, ctx: KindContext): ValidationIssue[] {
  const k = q.key;
  if (value === undefined || value === null) return q.required ? [issue(k, 'WORK.ANSWER_REQUIRED')] : [];
  const parsed = answerSchemaFor(q).safeParse(value);
  if (!parsed.success) return [issue(k, 'WORK.ANSWER_INVALID')];
  if (q.required && !isAnswered(q, value)) return [issue(k, 'WORK.ANSWER_REQUIRED')];
  const v = parsed.data as Record<string, unknown>;
  const out: ValidationIssue[] = [];
  for (const a of anchorsOf(q, value)) if (!anchorInRange(a, ctx.content, ctx.questionMap)) out.push(issue(k, 'WORK.ANCHOR_INVALID'));
  for (const c of clausesOf(q, value)) if (!ctx.clauseIds.has(c)) out.push(issue(k, 'WORK.CLAUSE_NOT_IN_STANDARD'));

  switch (q.kind) {
    case 'preference_choice': {
      const choice = v['choice'] as string;
      const allowed = new Set<string>([...q.options, ...(q.allow_tie ? ['tie'] : []), ...(q.allow_both_unacceptable ? ['both_unacceptable'] : [])]);
      if (!allowed.has(choice)) out.push(issue(k, choice === 'tie' ? 'WORK.TIE_NOT_ALLOWED' : 'WORK.CHOICE_NOT_ALLOWED'));
      break;
    }
    case 'rank_order': {
      const order = v['order'] as string[][];
      const flat = order.flat();
      const keys = artefactKeys(ctx.content);
      const isPermutation = flat.length === keys.length && new Set(flat).size === flat.length && keys.every((x) => flat.includes(x));
      if (!isPermutation) out.push(issue(k, 'WORK.RANK_NOT_PERMUTATION'));
      if (!q.allow_ties && order.some((tier) => tier.length > 1)) out.push(issue(k, 'WORK.TIE_NOT_ALLOWED'));
      break;
    }
    case 'dimension_ratings': {
      const ratings = v['ratings'] as Record<string, string | number>;
      for (const d of q.dimensions) {
        const r = ratings[d.key];
        if (r === undefined) {
          if (q.required) out.push(issue(k, 'WORK.ANSWER_REQUIRED', 'blocking', { dimension: d.key }));
          continue;
        }
        const ok = d.mode === 'ab' ? typeof r === 'string' && [...artefactKeys(ctx.content), 'tie'].includes(r) : typeof r === 'number' && r >= 1 && r <= (d.scale ?? 5);
        if (!ok) out.push(issue(k, 'WORK.ANSWER_INVALID', 'blocking', { dimension: d.key }));
      }
      break;
    }
    case 'criteria_scores': {
      const scores = v['scores'] as Record<string, { value: number | null; na?: boolean; na_reason?: string; evidence: Anchor[] }>;
      for (const c of q.criteria) {
        const s = scores[c.key];
        if (!s || (s.value === null && !s.na)) {
          out.push(issue(k, 'WORK.ANSWER_REQUIRED', 'blocking', { criterion: c.key }));
          continue;
        }
        if (s.na) {
          if (!c.na_allowed) out.push(issue(k, 'WORK.NA_NOT_ALLOWED', 'blocking', { criterion: c.key }));
          else if (!s.na_reason || s.na_reason.trim() === '') out.push(issue(k, 'WORK.NA_REASON_REQUIRED', 'blocking', { criterion: c.key }));
          continue;
        }
        const allowedValues = c.binary || !c.chips ? [0, 1] : c.chips.map((x) => x.value);
        if (!allowedValues.includes(s.value as number)) out.push(issue(k, 'WORK.ANSWER_INVALID', 'blocking', { criterion: c.key }));
        if (c.evidence_below_top_band && (s.value as number) < topBand(c) && s.evidence.length === 0) {
          out.push(issue(k, 'WORK.EVIDENCE_REQUIRED_BELOW_TOP_BAND', 'blocking', { criterion: c.key }));
        }
      }
      break;
    }
    case 'step_ratings': {
      const steps = v['steps'] as Record<string, { rating: string; rewrite_md?: string }>;
      const art = ctx.content.artefacts.find((a) => a.key === q.artefact);
      const stepKeys = art?.kind === 'step_structured' ? art.steps.map((s) => s.key) : [];
      for (const sk of stepKeys) {
        const r = steps[sk];
        if (!r) out.push(issue(k, 'WORK.ANSWER_REQUIRED', 'blocking', { step: sk }));
        else if (!q.labels.includes(r.rating)) out.push(issue(k, 'WORK.ANSWER_INVALID', 'blocking', { step: sk }));
        else if (r.rewrite_md !== undefined && !q.allow_rewrite) out.push(issue(k, 'WORK.REWRITE_NOT_ALLOWED', 'blocking', { step: sk }));
      }
      break;
    }
    case 'criteria_builder': {
      const criteria = v['criteria'] as { statement: string; weight: number }[];
      if (criteria.length < q.min || criteria.length > q.max) out.push(issue(k, 'WORK.CRITERIA_COUNT', 'blocking', { min: q.min, max: q.max }));
      criteria.forEach((c, i) => {
        if (c.statement.trim() === '') out.push(issue(k, 'WORK.CRITERION_EMPTY', 'blocking', { index: i + 1 }));
        if (c.weight < q.weight_range[0] || c.weight > q.weight_range[1]) out.push(issue(k, 'WORK.WEIGHT_OUT_OF_RANGE', 'blocking', { index: i + 1 }));
      });
      const dismissed = (v['lint_dismissals'] as Record<string, string> | undefined) ?? {};
      for (const l of lintCriteria(criteria.map((c) => c.statement))) {
        if (dismissed[`${l.index}:${l.rule}`] === undefined) out.push(issue(k, `WORK.LINT_${l.rule.toUpperCase()}`, 'advice', { index: l.index }));
      }
      break;
    }
    case 'free_text': {
      const words = wordsOf(v['text'] as string);
      if (q.min_words > 0 && words < q.min_words && q.required) out.push(issue(k, 'WORK.MIN_WORDS', 'blocking', { min: q.min_words, words }));
      if (q.max_words !== undefined && words > q.max_words) out.push(issue(k, 'WORK.MAX_WORDS', 'blocking', { max: q.max_words, words }));
      const sMin = q.suggested_min_words;
      const sMax = q.suggested_max_words;
      if ((sMin !== undefined && words < sMin) || (sMax !== undefined && words > sMax)) {
        out.push(issue(k, 'WORK.REASON_LENGTH_GUIDE', 'advice', { words, min: sMin ?? 0, max: sMax ?? 0 }));
      }
      if (q.citations === 'required' && (v['clause_chips'] as string[]).length === 0) out.push(issue(k, 'WORK.CITATION_REQUIRED'));
      break;
    }
    case 'flags': {
      const selected = v['selected'] as string[];
      const anchorsBy = v['anchors'] as Record<string, Anchor[]>;
      for (const f of selected) {
        const def = q.flags.find((x) => x.key === f);
        if (!def) out.push(issue(k, 'WORK.ANSWER_INVALID', 'blocking', { flag: f }));
        else if (def.needs_anchor && (anchorsBy[f] ?? []).length === 0) out.push(issue(k, 'WORK.ANCHOR_REQUIRED', 'blocking', { flag: f }));
      }
      break;
    }
    case 'confidence':
      if (!q.levels.includes(v['value'] as string)) out.push(issue(k, 'WORK.ANSWER_INVALID'));
      break;
    case 'overall_pass': {
      if (q.rule === 'derived_from_criteria') {
        const cq = ctx.questions.find((x): x is Q<'criteria_scores'> => x.kind === 'criteria_scores' && (q.criteria_question === undefined || x.key === q.criteria_question));
        const derived = cq ? deriveCriteria(cq, ctx.answers[cq.key]).overallPass : null;
        if (derived !== null && derived !== v['value'] && !((v['override_reason'] as string | undefined)?.trim())) out.push(issue(k, 'WORK.OVERRIDE_REASON_REQUIRED'));
      }
      break;
    }
    case 'markdown_response': {
      const words = wordsOf(v['response_md'] as string);
      const outOfRange = (q.min_words !== undefined && words < q.min_words) || (q.max_words !== undefined && words > q.max_words);
      if (outOfRange) out.push(issue(k, 'WORK.LENGTH_OUT_OF_RANGE', q.hard_limits ? 'blocking' : 'advice', { words, min: q.min_words ?? 0, max: q.max_words ?? 0 }));
      if (q.mode === 'prompt_and_response' && !((v['prompt_md'] as string | undefined)?.trim())) out.push(issue(k, 'WORK.ANSWER_REQUIRED', 'blocking', { part: 'prompt' }));
      break;
    }
    case 'code_response': {
      if (!q.languages.includes(v['language'] as string)) out.push(issue(k, 'WORK.LANGUAGE_NOT_ALLOWED'));
      if ((v['source'] as string).trim() === '') out.push(issue(k, 'WORK.SOURCE_EMPTY'));
      const run = v['last_run'] as { failed: number; errored: number } | null | undefined;
      // Test results are advice, never a gate ("you can still submit", W-04).
      if (run && run.failed + run.errored > 0) out.push(issue(k, 'WORK.TESTS_NOT_PASSING', 'advice', { failed: run.failed, errored: run.errored }));
      break;
    }
    case 'live_chat_turns':
      if ((v['turns'] as unknown[]).length > q.turn_limit) out.push(issue(k, 'WORK.TURN_LIMIT'));
      break;
    case 'attestation':
      break;
    default:
      break;
  }
  return out;
}

/** Agreement scale per question kind (§2.3.6): 16 computes agreement without knowing the brief type. */
export function measureOf(q: Question): MeasureScale {
  switch (q.kind) {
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

/** Normalised value per question for agreement (`toComparable`); `none` measures are not aggregated. */
export function comparableOf(q: Question, value: unknown): unknown {
  const parsed = answerSchemaFor(q).safeParse(value);
  if (!parsed.success) return null;
  const v = parsed.data as Record<string, unknown>;
  switch (q.kind) {
    case 'preference_choice':
      return v['choice'];
    case 'preference_strength':
      return v['value'];
    case 'rank_order':
      return v['order'];
    case 'dimension_ratings':
      return v['ratings'];
    case 'criteria_scores':
      return Object.fromEntries(Object.entries(v['scores'] as Record<string, { value: number | null; na?: boolean }>).map(([c, s]) => [c, s.na ? 'na' : s.value]));
    case 'step_ratings':
      return Object.fromEntries(Object.entries(v['steps'] as Record<string, { rating: string }>).map(([s, r]) => [s, r.rating]));
    case 'flags':
      return [...(v['selected'] as string[])].sort();
    case 'confidence':
      return v['value'];
    case 'overall_pass':
      return v['value'];
    default:
      return null;
  }
}

const VAGUE = /\b(appropriate|appropriately|good|well|proper|properly|reasonable|adequate|nice)\b/iu;

/**
 * Rule-based lint for criteria authoring (W-03 author mode): compound criteria ("contains 'and'"), vague verbs,
 * empty statements. Advice with a dismissal reason, never AI-generated content (C16).
 */
export function lintCriteria(statements: readonly string[]): { index: number; rule: 'compound' | 'vague' | 'duplicate' }[] {
  const out: { index: number; rule: 'compound' | 'vague' | 'duplicate' }[] = [];
  const seen = new Map<string, number>();
  statements.forEach((raw, i) => {
    const s = raw.trim();
    if (s === '') return;
    if (/\b(and|or)\b/iu.test(s)) out.push({ index: i + 1, rule: 'compound' });
    if (VAGUE.test(s)) out.push({ index: i + 1, rule: 'vague' });
    const norm = s.toLowerCase().replace(/\s+/gu, ' ');
    if (seen.has(norm)) out.push({ index: i + 1, rule: 'duplicate' });
    else seen.set(norm, i);
  });
  return out;
}

/** Lenient per-question draft schema (§4.2 rule 4): right shape and size limits, completeness not checked. */
export function partialAnswerSchemaFor(q: Question): z.ZodType {
  const full = answerSchemaFor(q);
  return full instanceof z.ZodObject ? full.partial() : full;
}
