/**
 * Text lint for public Ledger prose (20 §2.2 `body_md`, shortfall notes, restatement reasons): banned words for the
 * public audience, and no hand-typed numbers. Figures and parameters are tokens (`{{figure:LG-…}}`, `{{param:…}}`);
 * dates (YYYY-MM-DD) and quarters (YYYY-Qn) are allowed.
 */
import { lintBannedWords } from '@pantheons/lexicon';

export interface LintFinding {
  readonly kind: 'banned' | 'digit' | 'unknown_token';
  readonly match: string;
  readonly index: number;
}

const TOKEN = /\{\{(figure|param):([A-Za-z0-9_.-]+)\}\}/g;
const ANY_TOKEN = /\{\{[^}]*\}\}/g;
const DATE = /\b\d{4}-\d{2}-\d{2}\b/g;
const QUARTER = /\b\d{4}-Q[1-4]\b/g;

function blank(text: string, pattern: RegExp): string {
  return text.replace(pattern, (m) => ' '.repeat(m.length));
}

export function lintLedgerText(text: string, options: { allowDigits?: boolean } = {}): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const f of lintBannedWords(text, { audience: 'public' })) findings.push({ kind: 'banned', match: f.match, index: f.index });
  for (const m of text.matchAll(ANY_TOKEN)) {
    if (!new RegExp(`^${TOKEN.source}$`).test(m[0])) findings.push({ kind: 'unknown_token', match: m[0], index: m.index ?? 0 });
  }
  if (!options.allowDigits) {
    const stripped = blank(blank(blank(text, ANY_TOKEN), DATE), QUARTER);
    for (const m of stripped.matchAll(/\d+/g)) findings.push({ kind: 'digit', match: m[0], index: m.index ?? 0 });
  }
  return findings.sort((a, b) => a.index - b.index);
}

/** Metric keys a text cites through `{{figure:LG-…}}`. */
export function figureTokens(text: string): string[] {
  return [...text.matchAll(TOKEN)].filter((m) => m[1] === 'figure').map((m) => m[2]!);
}
