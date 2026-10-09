/**
 * Item content manifest `item-content/1` (15 §2.3.4) and the anchor grammar (§2.3.5). Binary media are
 * `platform.files` references served by short-lived signed URLs after an RLS-checked query; model identity is
 * never in the manifest unless the lab sets `hide_source_model: false`.
 */
import { z } from 'zod';

export const ARTEFACT_KINDS = ['prose', 'markdown', 'conversation', 'code', 'image', 'audio', 'video', 'document', 'step_structured'] as const;
export type ArtefactKind = (typeof ARTEFACT_KINDS)[number];

export const ANCHOR_KINDS = ['span', 'turn', 'line_range', 'region', 'time_range', 'page', 'step', 'criterion', 'answer'] as const;
export type AnchorKind = (typeof ANCHOR_KINDS)[number];

const key = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const fileId = z.string().min(1).max(64);
const text = z.string().max(400_000);

const turn = z.object({ role: z.enum(['user', 'model', 'system']), text });

export const artefactSchema = z.discriminatedUnion('kind', [
  z.object({ key, kind: z.literal('prose'), text, label: z.string().max(80).optional() }),
  z.object({ key, kind: z.literal('markdown'), text, label: z.string().max(80).optional() }),
  z.object({ key, kind: z.literal('conversation'), turns: z.array(turn).min(1).max(200), label: z.string().max(80).optional() }),
  z.object({ key, kind: z.literal('code'), text, language: z.string().min(1).max(40), label: z.string().max(80).optional() }),
  z.object({
    key,
    kind: z.literal('image'),
    file_id: fileId,
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    alt_text: z.string().max(2000).nullable(),
    label: z.string().max(80).optional(),
  }),
  z.object({
    key,
    kind: z.literal('audio'),
    file_id: fileId,
    duration_ms: z.number().int().positive(),
    transcript_file_id: fileId.nullable().optional(),
    alt_text: z.string().max(2000).nullable().optional(),
    label: z.string().max(80).optional(),
  }),
  z.object({
    key,
    kind: z.literal('video'),
    file_id: fileId,
    duration_ms: z.number().int().positive(),
    captions_file_id: fileId.nullable().optional(),
    label: z.string().max(80).optional(),
  }),
  z.object({ key, kind: z.literal('document'), file_id: fileId, page_count: z.number().int().positive(), label: z.string().max(80).optional() }),
  z.object({
    key,
    kind: z.literal('step_structured'),
    steps: z.array(z.object({ key, text })).min(1).max(100),
    label: z.string().max(80).optional(),
  }),
]);
export type Artefact = z.infer<typeof artefactSchema>;

const promptSchema = z.union([
  z.object({ kind: z.literal('conversation'), turns: z.array(turn).min(1).max(200) }),
  z.object({ kind: z.enum(['prose', 'markdown']), text }),
]);

export const contentManifestSchema = z.object({
  schema: z.literal('item-content/1'),
  prompt: promptSchema.optional(),
  system_context: z.object({ kind: z.literal('prose'), text, collapsed: z.boolean().optional() }).optional(),
  artefacts: z.array(artefactSchema).max(26),
  reference_answer: z.object({ kind: z.enum(['prose', 'markdown']), text }).optional(),
  attachments: z.array(z.object({ file_id: fileId, label: z.string().min(1).max(200) })).max(20).optional(),
  /** W-04 brief card: what to write, constraints, the acceptance checks the Referee applies. */
  brief_card: z
    .object({
      task: z.string().min(1).max(4000),
      constraints: z.array(z.string().min(1).max(400)).max(20).optional(),
      acceptance_checks: z.array(z.string().min(1).max(400)).max(20).optional(),
    })
    .optional(),
  /** W-04 rewrite mode: the response to rewrite. */
  original: z.object({ kind: z.enum(['prose', 'markdown']), text }).optional(),
  /** W-04 code briefs. */
  starter_code: z.object({ language: z.string().min(1).max(40), text }).optional(),
  display: z.object({ randomise_order: z.boolean().optional(), hide_source_model: z.boolean().optional() }).optional(),
});
export type ContentManifest = z.infer<typeof contentManifestSchema>;

const unit = z.number().min(0).max(1);
export const anchorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('span'), artefact: key, start: z.number().int().min(0), end: z.number().int().min(1), quote_sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.object({ kind: z.literal('turn'), artefact: key, turn: z.number().int().min(0) }),
  z.object({ kind: z.literal('line_range'), artefact: key, from: z.number().int().min(1), to: z.number().int().min(1) }),
  z.object({ kind: z.literal('region'), artefact: key, x: unit, y: unit, w: unit, h: unit }),
  z.object({ kind: z.literal('time_range'), artefact: key, start_ms: z.number().int().min(0), end_ms: z.number().int().min(1) }),
  z.object({ kind: z.literal('page'), artefact: key, page: z.number().int().min(1) }),
  z.object({ kind: z.literal('step'), artefact: key, step: key }),
  z.object({ kind: z.literal('criterion'), question: z.string().min(1).max(64), criterion: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('answer'), question: z.string().min(1).max(64) }),
]);
export type Anchor = z.infer<typeof anchorSchema>;

/** Text of an artefact for span anchors (prose, markdown, code). */
function artefactText(a: Artefact): string | null {
  return a.kind === 'prose' || a.kind === 'markdown' || a.kind === 'code' ? a.text : null;
}

/**
 * Does the anchor point at something that exists, in range (§2.3.5 "Validators check anchors point to existing
 * artefacts and in-range positions")? `questions` maps question key → criterion keys for `criterion` anchors.
 */
export function anchorInRange(anchor: Anchor, content: ContentManifest, questions: ReadonlyMap<string, readonly string[]>): boolean {
  if (anchor.kind === 'criterion') return questions.get(anchor.question)?.includes(anchor.criterion) ?? false;
  if (anchor.kind === 'answer') return questions.has(anchor.question);
  const a = content.artefacts.find((x) => x.key === anchor.artefact);
  if (!a) return false;
  switch (anchor.kind) {
    case 'span': {
      const t = artefactText(a);
      return t !== null && anchor.start < anchor.end && anchor.end <= t.length;
    }
    case 'turn':
      return a.kind === 'conversation' && anchor.turn < a.turns.length;
    case 'line_range': {
      const t = artefactText(a);
      return t !== null && anchor.from <= anchor.to && anchor.to <= t.split('\n').length;
    }
    case 'region':
      return (a.kind === 'image' || a.kind === 'video' || a.kind === 'document') && anchor.x + anchor.w <= 1 && anchor.y + anchor.h <= 1;
    case 'time_range':
      return (a.kind === 'audio' || a.kind === 'video') && anchor.start_ms < anchor.end_ms && anchor.end_ms <= a.duration_ms;
    case 'page':
      return a.kind === 'document' && anchor.page <= a.page_count;
    case 'step':
      return a.kind === 'step_structured' && a.steps.some((s) => s.key === anchor.step);
  }
}

/** Words in the prose a mobile rule cares about (D-68: "text ≤ 400 words", "≤ 600 words"). */
export function artefactWords(a: Artefact): number {
  const t = a.kind === 'conversation' ? a.turns.map((x) => x.text).join(' ') : artefactText(a);
  if (t === null) return 0;
  const trimmed = t.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/u).length;
}
