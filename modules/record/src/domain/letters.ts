/**
 * Reference letters (19 §3.7, §3.8, §4.6). `generateLetterDraft` is the deterministic, versioned template (no LLM, P2):
 * one paragraph per covered entry built from its frozen facts, a purpose-specific opening and the signer's basis.
 * Every factual sentence is a claim that links to an entry version; `traceClaims` refuses a body with a factual
 * sentence that maps to no claim (REC-12 `record.letter_claims_trace_to_entries`).
 */
import { lintBannedWords } from '@pantheons/lexicon';

export const LETTER_TEMPLATE_VERSION = 'letter-v1';
export const LETTER_PURPOSES = ['job_application', 'licensing_body', 'academic', 'general'] as const;
export type LetterPurpose = (typeof LETTER_PURPOSES)[number];
export const DECLINE_REASON_CODES = ['client_terms_limit_detail', 'insufficient_shared_work', 'conflict_of_interest', 'other'] as const;
export const ALTERNATIVES = ['sector_only_letter', 'other_signer'] as const;

export interface LetterEntry {
  readonly lineageId: string;
  readonly entryId: string;
  readonly entryType: 'engagement' | 'level';
  readonly title: string | null;
  readonly sectorLabel: string | null;
  readonly role: string | null;
  readonly startedOn: string | null;
  readonly endedOn: string | null;
  readonly facts: Readonly<Record<string, unknown>>;
  readonly levelLabel?: string;
  readonly finalisedOn?: string | null;
}

export interface Claim {
  readonly claim_key: string;
  readonly entry_lineage_id: string | null;
  readonly entry_version_id: string | null;
  readonly text: string;
}

export interface LetterDraft {
  readonly templateVersion: string;
  readonly body: string;
  readonly claims: Claim[];
}

const OPENING: Readonly<Record<LetterPurpose, string>> = {
  job_application: 'I write in support of {holder} in connection with an application for employment.',
  licensing_body: 'I write in support of {holder} for the attention of a licensing or professional development body.',
  academic: 'I write in support of {holder} in connection with an academic application.',
  general: 'I write in support of {holder}.',
};

/** The signer's basis (19 §4.6 item 1, Q-2.6, D-57): stated in every letter. */
export const BASIS_SENTENCE = 'I have not reviewed every brief personally; this letter relies on Referee records kept by Pantheons AI.';

const ROLE_LABEL: Readonly<Record<string, string>> = {
  practitioner: 'Practitioner',
  referee: 'Referee',
  standards_author: 'Standards Author',
  panel_lead: 'Panel Lead',
};

function pct(bps: number): string {
  const value = bps / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** Sentences for one entry, each a claim (a sector-only letter keeps the sector, dates and role only). */
function entryClaims(entry: LetterEntry, sectorOnly: boolean): Claim[] {
  const claims: Claim[] = [];
  const add = (suffix: string, text: string) =>
    claims.push({ claim_key: `${entry.lineageId}:${suffix}`, entry_lineage_id: entry.lineageId, entry_version_id: entry.entryId, text });
  if (entry.entryType === 'engagement') {
    const what = sectorOnly || !entry.title ? `An expert evaluation engagement for a client in the ${entry.sectorLabel ?? 'stated'} sector` : `${entry.title} (${entry.sectorLabel ?? ''})`.replace(' ()', '');
    const when = entry.startedOn && entry.endedOn ? `, from ${entry.startedOn} to ${entry.endedOn}` : entry.startedOn ? `, from ${entry.startedOn}` : '';
    const role = entry.role ? `, as ${ROLE_LABEL[entry.role] ?? entry.role}` : '';
    add('engagement', `${what}${when}${role}.`);
    if (!sectorOnly) {
      const accepted = entry.facts['briefs_accepted'];
      if (typeof accepted === 'number' && accepted > 0) add('briefs', `Briefs accepted on this engagement: ${accepted}.`);
      const n = entry.facts['review_n'];
      const agreement = entry.facts['review_agreement_bps'];
      if (typeof n === 'number' && n > 0 && typeof agreement === 'number') {
        add('agreement', `Agreement with Referee review on this engagement was ${pct(agreement)}% across ${n} reviews.`);
      }
    }
  } else {
    const field = typeof entry.facts['field_label'] === 'string' ? ` in ${entry.facts['field_label'] as string}` : '';
    const since = entry.finalisedOn ? ` since ${entry.finalisedOn}` : '';
    add('level', `Holds the level ${entry.levelLabel ?? String(entry.facts['level_code'] ?? '')}${field}${since}.`);
  }
  return claims;
}

export function generateLetterDraft(input: {
  purpose: LetterPurpose;
  holder: string;
  entries: readonly LetterEntry[];
  sectorOnly?: boolean;
}): LetterDraft {
  const claims = input.entries.flatMap((e) => entryClaims(e, input.sectorOnly ?? false));
  const paragraphs = [
    OPENING[input.purpose].replace('{holder}', input.holder),
    ...input.entries.map((e) => claims.filter((c) => c.entry_lineage_id === e.lineageId).map((c) => c.text).join(' ')),
    BASIS_SENTENCE,
  ];
  return { templateVersion: LETTER_TEMPLATE_VERSION, body: paragraphs.join('\n\n'), claims };
}

/** Sentences of a body: split on terminal punctuation followed by space or a line break. */
export function sentences(body: string): string[] {
  return body
    .split(/\n+/)
    .flatMap((p) => p.split(/(?<=[.!?])\s+/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Claim tracer (19 §4.6 item 3): any sentence with a digit, or naming a covered engagement title or a client, must
 * equal a claim's text; opinion sentences are allowed and are the signer's. Returns the untraceable sentences.
 */
export function traceClaims(body: string, claims: readonly Claim[], references: { titles: readonly string[]; clientNames: readonly string[] }): string[] {
  const claimed = new Set(claims.map((c) => norm(c.text)));
  claimed.add(norm(BASIS_SENTENCE));
  const refs = [...references.titles, ...references.clientNames].map(norm).filter((r) => r.length > 0);
  return sentences(body).filter((s) => {
    const n = norm(s);
    if (claimed.has(n)) return false;
    const factual = /\d/.test(s) || refs.some((r) => n.includes(r));
    return factual;
  });
}

/** Claims after signer edits: template claims still present, plus the signer's opinion sentences (claim_key signer_opinion). */
export function claimsForBody(body: string, claims: readonly Claim[]): Claim[] {
  const present = new Set(sentences(body).map(norm));
  const kept = claims.filter((c) => present.has(norm(c.text)));
  const known = new Set(kept.map((c) => norm(c.text)));
  known.add(norm(BASIS_SENTENCE));
  const opinions = sentences(body)
    .filter((s) => !known.has(norm(s)) && !/\d/.test(s))
    .map((text) => ({ claim_key: 'signer_opinion', entry_lineage_id: null, entry_version_id: null, text }));
  return [...kept, ...opinions];
}

/** Typed signature equals the signer's verified professional name (D-69), ignoring case and spacing. */
export function signatureMatches(typed: string, verifiedName: string): boolean {
  const n = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('en');
  return n(typed).length > 0 && n(typed) === n(verifiedName);
}

export function letterBannedFindings(body: string): string[] {
  return lintBannedWords(body, { audience: 'public' }).map((f) => f.match);
}
