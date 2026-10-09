/**
 * Copy checks on text 13 shows to practitioners or labs verbatim: release reasons (E-24, E-25, S-26), notice "why"
 * (E-25: "specific reason, never 'business needs' alone"), SOW clauses (§4.3 step 2 "banned-word and placeholder
 * lint"). Pure wrappers over @pantheons/lexicon plus the stand-alone vague-reason rule.
 */
import { lintCopy, type Audience, type CopyFinding } from '@pantheons/lexicon';

/** Phrases that are not a reason on their own (E-25). Matched against the whole text, trimmed and de-punctuated. */
const VAGUE_REASONS = [
  'business needs',
  'business need',
  'business reasons',
  'business reason',
  'operational reasons',
  'operational needs',
  'internal reasons',
  'client request',
  'client needs',
  'policy change',
  'various reasons',
  'other',
  'n/a',
];

export interface ReasonLintFinding {
  readonly kind: 'banned' | 'placeholder' | 'vague' | 'too_short';
  readonly match: string;
}

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.!,;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lints a practitioner-visible reason. A reason must be at least a short sentence (≥ 4 words) and not a stock phrase. */
export function lintReason(text: string, audience: Audience = 'practitioner'): ReasonLintFinding[] {
  const out: ReasonLintFinding[] = lintCopy(text, { audience }).map((f: CopyFinding) => ({
    kind: f.kind === 'placeholder' ? ('placeholder' as const) : ('banned' as const),
    match: f.match,
  }));
  const n = normalise(text);
  if (VAGUE_REASONS.includes(n)) out.push({ kind: 'vague', match: text.trim() });
  else if (n.split(' ').filter((w) => w.length > 0).length < 4) out.push({ kind: 'too_short', match: text.trim() });
  return out;
}

/** Banned words and unresolved placeholders in lab-facing document text (SOW clauses). */
export function lintDocumentText(text: string): ReasonLintFinding[] {
  return lintCopy(text, { audience: 'lab' }).map((f) => ({ kind: f.kind === 'placeholder' ? ('placeholder' as const) : ('banned' as const), match: f.match }));
}
