/**
 * Referee review rules (16 §3.1–§3.3, §4.2): decision guards, rework cap, the E-26 period band, tone lint and the
 * must-fix word rule. Pure functions over plain facts; commands load the facts and the database re-checks.
 */
import { lintBannedWords } from '@pantheons/lexicon';
import { lowerMedian } from './stats/proportion';

export const BANDS = ['below', 'approaching', 'meets', 'exceeds'] as const;
export type Band = (typeof BANDS)[number];
export const SEVERITIES = ['must_fix', 'note'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const ISSUE_OPEN_STATES = ['draft', 'open', 'replied', 'addressed'] as const;
export const ESCALATION_REASONS = ['standard_gap', 'outside_subspecialty', 'conflict_of_interest', 'rework_cap_reached', 'overlap_disagreement'] as const;
export type EscalationReason = (typeof ESCALATION_REASONS)[number];
export const ANCHOR_KINDS = ['question', 'span', 'step', 'criterion', 'region', 'time_range', 'general'] as const;

/** Whitespace word count, as `quality.word_count` (W-05 "at least 15 words", E-28 "at least 50 words"). */
export function wordCount(text: string | null | undefined): number {
  if (!text) return 0;
  const trimmed = text.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
}

export const MUST_FIX_MIN_WORDS = 15;
export const CHALLENGE_STATEMENT_MIN_WORDS = 50;
export const WITHDRAW_REASON_MIN_CHARS = 10;

/**
 * Unqualified judgments that never belong in a Referee comment without a clause behind them (W-05 tone lint).
 * [decided in build: the blueprint names the rule, not the list; a short, conservative list of personal judgments.]
 */
const UNQUALIFIED_JUDGMENTS: readonly RegExp[] = [
  /\blazy\b/i,
  /\bcareless(?:ly|ness)?\b/i,
  /\bsloppy\b/i,
  /\bstupid\b/i,
  /\bincompetent\b/i,
  /\bridiculous\b/i,
  /\bnonsense\b/i,
  /\bobviously wrong\b/i,
  /\byou clearly (?:did not|didn't)\b/i,
  /\bterrible\b/i,
  /\bawful\b/i,
  /\bpathetic\b/i,
];

export interface ToneFinding {
  readonly kind: 'banned' | 'judgment';
  readonly match: string;
}

/** Tone lint for issue comments and replies seen by the practitioner (banned words + unqualified judgments). */
export function toneLint(text: string): ToneFinding[] {
  const findings: ToneFinding[] = lintBannedWords(text, { audience: 'practitioner' }).map((f) => ({ kind: 'banned' as const, match: f.match }));
  for (const pattern of UNQUALIFIED_JUDGMENTS) {
    const m = pattern.exec(text);
    if (m) findings.push({ kind: 'judgment', match: m[0] });
  }
  return findings;
}

export interface IssueFacts {
  readonly severity: Severity;
  readonly status: string;
  readonly deletedAt: string | null;
}

/** Live must-fix issues block approval (16 §3.1: no must_fix in draft/open/replied/addressed). */
export function openMustFixCount(issues: readonly IssueFacts[]): number {
  return issues.filter((i) => i.deletedAt === null && i.severity === 'must_fix' && (ISSUE_OPEN_STATES as readonly string[]).includes(i.status)).length;
}

export type ReworkOutcome = { kind: 'rework' } | { kind: 'escalate'; reason: 'rework_cap_reached' };

/**
 * RequestRework at the cap becomes an escalation (16 §4.2 step 5, D-48, Q-INV-15): rework is allowed while
 * `reworkRound < cap`; at the cap the review escalates with `rework_cap_reached`.
 */
export function reworkOrEscalate(reworkRound: number, cap: number | null): ReworkOutcome {
  if (cap !== null && reworkRound >= cap) return { kind: 'escalate', reason: 'rework_cap_reached' };
  return { kind: 'rework' };
}

/** E-27 header outcome type for a decision. */
export function outcomeType(decision: 'approved' | 'rework_requested' | 'escalated' | 'not_accepted', hasNotes: boolean): string {
  switch (decision) {
    case 'approved':
      return hasNotes ? 'approved_with_notes' : 'approved';
    case 'rework_requested':
      return 'returned_for_rework';
    case 'escalated':
      return 'escalated';
    default:
      return 'not_accepted';
  }
}

/**
 * Period band on E-26 (16 §4.8.10): the lower median of decisive review bands on the ordered scale
 * below < approaching < meets < exceeds; null below `minReviews`.
 */
export function periodBand(bands: readonly Band[], minReviews: number): Band | null {
  if (bands.length < minReviews || bands.length === 0) return null;
  const median = lowerMedian(bands.map((b) => BANDS.indexOf(b)));
  return median === null ? null : (BANDS[median] as Band);
}

/** Load cap: decisive reviews started in the trailing 24 h must be below the cap (16 §4.2 step 2). */
export function underLoadCap(startedLast24h: number, cap: number): boolean {
  return startedLast24h < cap;
}

/** The pseudonymous Referee label shown to authors (D-40): `RF-` + 6 Crockford characters from a stable hash. */
export function refereeLabel(hashHex: string): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let out = '';
  for (let i = 0; i < 6; i += 1) out += alphabet[Number.parseInt(hashHex.slice(i * 2, i * 2 + 2), 16) % 32];
  return `RF-${out}`;
}
