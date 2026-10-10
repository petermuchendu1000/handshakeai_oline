/**
 * The two text checks 26 names, as pure functions.
 *
 * 1. Breach-explanation notes (§4.5 step 6, C6): a ≤ 500-character footnote 20 Open Ledger publishes. It must
 *    carry no personal data, so it may name no person, email, phone number, typed ID or long digit run
 *    (`PLATFORM.NOTE_CONTAINS_PERSONAL_DATA`).
 * 2. Incident and maintenance text (§5.1 "Text lint (no personal or tenant data)"): the same rule, plus no lab
 *    organisation name, which the caller supplies because Platform never reads 13's tables.
 */

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?:\+\d[\d\s()-]{7,})/;
/** Typed IDs (00 §3.2) and `DEL-`/`INC-`/`ERR-` refs are identifiers, not prose; a note must not carry them. */
const TYPED_ID = /\b[a-z]{2,4}_[0-9A-HJKMNP-TV-Z]{10,}\b/;
const LONG_DIGITS = /\b\d{6,}\b/;
/** "Name Surname" with both parts capitalised; a deliberate over-reach, because a note never needs a person. */
const PERSON_NAME = /\b[A-Z][a-z]{1,20}\s+[A-Z][a-z]{1,20}\b/;

export const NOTE_MAX_CHARS = 500;

export type LintFinding = 'too_long' | 'email' | 'phone' | 'typed_id' | 'long_digits' | 'person_name' | 'tenant_name';

export interface LintResult {
  readonly ok: boolean;
  readonly findings: readonly LintFinding[];
}

/**
 * `allowedProperNouns` keeps the check usable: "Better Stack", "Open Ledger", "Good Standing" and the like are
 * capitalised pairs the rule would otherwise reject.
 */
const ALLOWED_PROPER_NOUNS = [
  'Better Stack',
  'Open Ledger',
  'Good Standing',
  'Practice Record',
  'Work log',
  'Pantheons AI',
  'Trust and Safety',
  'Cloudflare Workers',
  'United Kingdom',
] as const;

function stripAllowed(text: string, extra: readonly string[]): string {
  let out = text;
  for (const phrase of [...ALLOWED_PROPER_NOUNS, ...extra]) out = out.split(phrase).join(' ');
  return out;
}

export function lintPublicNote(
  text: string,
  options: { maxChars?: number; forbiddenNames?: readonly string[]; allowedProperNouns?: readonly string[] } = {},
): LintResult {
  const findings: LintFinding[] = [];
  const max = options.maxChars ?? NOTE_MAX_CHARS;
  if (text.length > max) findings.push('too_long');
  if (EMAIL.test(text)) findings.push('email');
  if (PHONE.test(text)) findings.push('phone');
  if (TYPED_ID.test(text)) findings.push('typed_id');
  if (LONG_DIGITS.test(text)) findings.push('long_digits');
  const lowerText = text.toLowerCase();
  for (const name of options.forbiddenNames ?? []) {
    if (name.length >= 3 && lowerText.includes(name.toLowerCase())) {
      findings.push('tenant_name');
      break;
    }
  }
  if (PERSON_NAME.test(stripAllowed(text, options.allowedProperNouns ?? []))) findings.push('person_name');
  return { ok: findings.length === 0, findings };
}

/** S-06: the tokens of a missing path, for `SuggestForMissingRoute` (26 §4.10 item 3). */
export function pathTokens(path: string): string[] {
  return path
    .replace(/^https?:\/\/[^/]+/i, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t))
    .filter((t) => !['www', 'html', 'php', 'index', 'page', 'api'].includes(t.toLowerCase()))
    .slice(0, 6)
    .map((t) => t.toLowerCase());
}
