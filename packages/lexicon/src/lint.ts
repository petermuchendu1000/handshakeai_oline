/**
 * Copy lint: the pure function behind 22's `LINT-BANNED`, 23's `CNT-BANNED`, 18's banned-word check
 * and `pnpm copy:lint`. Callers wrap findings in their own rule IDs.
 */
import { BANNED_TERMS, PRETEXT_TERMS, type BannedScope } from './banned';

/** Who reads the copy. Public marketing reaches practitioners, so it gets the practitioner list too. */
export type Audience = 'practitioner' | 'public' | 'lab' | 'staff';

export interface LintOptions {
  audience: Audience;
  /** Standing notification types and pages (adds "final", 22). */
  standing?: boolean;
}

export interface CopyFinding {
  readonly kind: 'banned' | 'pretext' | 'placeholder';
  readonly termId: string;
  readonly match: string;
  readonly index: number;
  readonly line: number;
  readonly column: number;
  readonly useInstead: string | null;
}

function scopesFor(options: LintOptions): Set<BannedScope> {
  const scopes = new Set<BannedScope>(['all']);
  if (options.audience === 'practitioner' || options.audience === 'public') scopes.add('practitioner');
  if (options.standing) scopes.add('standing');
  return scopes;
}

function position(text: string, index: number): { line: number; column: number } {
  const before = text.slice(0, index);
  const line = before.split('\n').length;
  return { line, column: index - before.lastIndexOf('\n') };
}

function allMatches(pattern: RegExp, text: string): RegExpExecArray[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  return [...text.matchAll(new RegExp(pattern.source, flags))];
}

/** Banned words for the audience. Overlapping entries report the earliest, longest match once. */
export function lintBannedWords(text: string, options: LintOptions): CopyFinding[] {
  const scopes = scopesFor(options);
  const findings: CopyFinding[] = [];
  for (const term of BANNED_TERMS) {
    if (!scopes.has(term.scope)) continue;
    for (const m of allMatches(term.pattern, text)) {
      findings.push({ kind: 'banned', termId: term.id, match: m[0], index: m.index, ...position(text, m.index), useInstead: term.useInstead });
    }
  }
  findings.sort((a, b) => a.index - b.index || b.match.length - a.match.length);
  return findings.filter((f, i) => i === 0 || !(f.index >= (findings[i - 1]?.index ?? -1) && f.index < (findings[i - 1]?.index ?? -1) + (findings[i - 1]?.match.length ?? 0)));
}

/**
 * Pretext words without evidence (A §0.6, 22 `LINT-PRETEXT`): reported when the block holds no
 * evidence marker. 22 passes its variables (`{evidence_list}`, `{reason_text}`) as markers.
 */
export function lintPretext(block: string, evidenceMarkers: readonly string[] = ['{evidence_list}', '{reason_text}']): CopyFinding[] {
  if (evidenceMarkers.some((m) => block.includes(m))) return [];
  return PRETEXT_TERMS.flatMap((t) => allMatches(t.pattern, block).map((m) => ({ kind: 'pretext' as const, termId: t.id, match: m[0], index: m.index, ...position(block, m.index), useInstead: 'Name the evidence' })));
}

const PLACEHOLDERS = /\[[^\]\n]{1,80}\]|\{\{[^}\n]*\}\}|\bTBD\b|\blorem ipsum\b/gi;

/**
 * Placeholders that may ship, matched as exact literals (case and spacing included); anything
 * else in brackets is still reported. Each entry names why it is allowed and when it goes.
 *
 * - `[to be added on incorporation]`: the legal pages (S-13 to S-18, S-21) and the footer entity
 *   line name the company number and registered office, which do not exist until the UK Ltd is
 *   incorporated (ADR-0015; working agreement, "Still needed from the founder"). Remove this
 *   entry when the registration details are filled in, so the lint catches any left behind.
 */
export const ALLOWED_PLACEHOLDERS: readonly string[] = ['[to be added on incorporation]'];

/**
 * Unresolved drafting placeholders (22 `LINT-PLACEHOLDER`, 23 `CNT-PLACEHOLDER`, S §0.3): `[...]`,
 * `{{…}}`, TBD, Lorem. Literals in `ALLOWED_PLACEHOLDERS` are not reported.
 */
export function lintPlaceholders(text: string): CopyFinding[] {
  return allMatches(PLACEHOLDERS, text).filter((m) => !ALLOWED_PLACEHOLDERS.includes(m[0])).map((m) => ({ kind: 'placeholder' as const, termId: 'placeholder', match: m[0], index: m.index, ...position(text, m.index), useInstead: null }));
}

/** Banned words and placeholders together: what `pnpm copy:lint` runs over catalogues. */
export function lintCopy(text: string, options: LintOptions): CopyFinding[] {
  return [...lintBannedWords(text, options), ...lintPlaceholders(text)].sort((a, b) => a.index - b.index);
}
