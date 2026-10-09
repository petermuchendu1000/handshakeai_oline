/**
 * Sharing rules (19 §3.3, §3.4, §4.3) and the Record-description lint (19 §3.2, §4.2 item 1). Pure.
 */
import { lintBannedWords } from '@pantheons/lexicon';

export const VISIBILITIES = ['private', 'link', 'public'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const PUBLIC_SECTIONS = ['masthead', 'credentials', 'levels', 'engagements', 'review_outcomes', 'reference_letters', 'qualifications'] as const;
export type PublicSection = (typeof PUBLIC_SECTIONS)[number];

/**
 * Expiry choices for a private link (E-36 "7 / 30 / 90 days / none"). `record.share_link.created` requires
 * `expires_at` (contract), so "none" is not offered until the contract allows a null [decided in build; reported].
 */
export const LINK_EXPIRY_DAYS = [7, 30, 90] as const;
export type LinkExpiryDays = (typeof LINK_EXPIRY_DAYS)[number];

export interface ShareableEntry {
  readonly status: 'in_progress' | 'final' | 'superseded';
  readonly finalisedAt: string | null;
}

/**
 * May the current version of a lineage become `link` or `public`? Only final entries (REC-16), and while an
 * authenticity review pauses sharing, only entries finalised before the pause (19 §4.3 item 5).
 */
export function mayShare(entry: ShareableEntry, pause: { paused: boolean; pausedSince: string | null }): 'ok' | 'not_shareable' | 'paused' {
  if (entry.status !== 'final') return 'not_shareable';
  if (pause.paused) {
    if (pause.pausedSince === null || entry.finalisedAt === null || entry.finalisedAt >= pause.pausedSince) return 'paused';
  }
  return 'ok';
}

/** Sections always include the masthead (19 §2.2 record_settings.public_sections). */
export function normaliseSections(sections: readonly string[]): PublicSection[] {
  const set = new Set<PublicSection>(['masthead']);
  for (const s of sections) if ((PUBLIC_SECTIONS as readonly string[]).includes(s)) set.add(s as PublicSection);
  return PUBLIC_SECTIONS.filter((s) => set.has(s));
}

/** Robots header for `/r/<handle>`: noindex unless the owner opted in (REC-6, D-18). */
export function robotsFor(isIndexable: boolean): string {
  return isIndexable ? 'index, follow' : 'noindex, nofollow';
}

/** A link expires once the view that reaches max_views is served (19 §3.3). */
export function linkStateAfterView(viewCount: number, maxViews: number | null): 'active' | 'expired' {
  return maxViews !== null && viewCount + 1 >= maxViews ? 'expired' : 'active';
}

/** Words that make an unverifiable claim (19 §4.2 item 1: "best", "top"). */
const UNVERIFIABLE = /\b(best|top|leading|world[- ]class|number one|#1)\b/i;

export interface DescriptionLintInput {
  readonly title: string;
  readonly scopeNote: string | null;
  readonly namedCreditAllowed: boolean;
  /** The client's names (legal and display) the description must not contain without named credit. */
  readonly clientNames: readonly string[];
}

export type DescriptionLintFinding = 'title_length' | 'scope_note_length' | 'client_name' | 'banned_word' | 'unverifiable_claim';

/** 19 §3.2 lint: length, no client name unless named credit, no banned words, no unverifiable claims. */
export function lintDescription(input: DescriptionLintInput): DescriptionLintFinding[] {
  const findings: DescriptionLintFinding[] = [];
  if (input.title.trim().length < 10 || input.title.length > 140) findings.push('title_length');
  if (input.scopeNote !== null && input.scopeNote.length > 400) findings.push('scope_note_length');
  const text = `${input.title}\n${input.scopeNote ?? ''}`;
  const lower = text.toLowerCase();
  if (!input.namedCreditAllowed && input.clientNames.some((n) => n.trim().length >= 2 && lower.includes(n.trim().toLowerCase()))) findings.push('client_name');
  if (lintBannedWords(text, { audience: 'public' }).length > 0) findings.push('banned_word');
  if (UNVERIFIABLE.test(text)) findings.push('unverifiable_claim');
  return findings;
}

/** The sector-default title (19 §3.2 CreateSectorDefault, E-35 state). */
export function sectorDefaultTitle(sectorLabel: string, fieldLabel: string | null): string {
  const base = `Expert evaluation engagement, ${sectorLabel}`;
  const withField = fieldLabel ? `${base} (${fieldLabel})` : base;
  return withField.length <= 140 ? withField : base.slice(0, 140);
}

/** `RC-` + six Crockford characters from six random bytes' worth of entropy (00 §3.3). */
export function recordRefFrom(randomCrockford6: string): string {
  return `RC-${randomCrockford6}`;
}
