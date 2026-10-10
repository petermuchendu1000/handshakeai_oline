/**
 * `content:lint` (23 §4.1 step 2). Pure library functions with stable rule IDs, so CI runs them without a database
 * (35 R-147): the key lists (active consents, gate keys, metric keys) come from the read-only preflight endpoint and
 * are passed in as `LintFacts`.
 *
 * The rules this file implements, in the document's order:
 *   CNT-BANNED       Playbook §5.2 and §10.2, through @pantheons/lexicon (one source, 33 §2.3, 35 R-145)
 *   CNT-PLACEHOLDER  unresolved [...], {{…}}, TBD, Lorem
 *   CNT-RAW-NUMBER   a statistic outside <LedgerFigure>, <BenchmarkTable>, <PaySheet> (C6/AP7, X11)
 *   CNT-METRIC       a <LedgerFigure metric> key 20 does not know
 *   CNT-GATE         a commitment phrase outside <Gate commitment="C#">, or a <Gate> missing a variant
 *   CNT-CONSENT      a named person, portrait, quote or video without an active consent id
 *   CNT-CLIENT-NAME  a client name or logo without an active case_study_naming / client_logo consent
 *   CNT-FRONTMATTER  the type's required frontmatter fields
 *   CNT-SLUG         a published slug changed without a redirect
 *   CNT-LINKS        internal links resolve to a route or redirect, and never to a retired page
 *   CNT-A11Y         alt text, captions and transcripts, heading order, tables not images
 *   CNT-LEGAL        legal documents: plain summary 1–8 bullets, label, effective date, numbered anchors
 *   CNT-CLAIMS       regulated-claim phrases (D-24, D-14)
 *   CNT-READING      (warning) summary reading level above the target
 */
import { lintBannedWords, type Audience } from '@pantheons/lexicon';

export const LINT_RULE_IDS = [
  'CNT-BANNED', 'CNT-PLACEHOLDER', 'CNT-RAW-NUMBER', 'CNT-METRIC', 'CNT-GATE', 'CNT-CONSENT', 'CNT-CLIENT-NAME',
  'CNT-FRONTMATTER', 'CNT-SLUG', 'CNT-LINKS', 'CNT-A11Y', 'CNT-LEGAL', 'CNT-CLAIMS', 'CNT-READING',
] as const;
export type LintRuleId = (typeof LINT_RULE_IDS)[number];

export interface LintFinding {
  readonly rule: LintRuleId;
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly line: number;
  readonly column: number;
  readonly match: string;
}

/** What the preflight endpoint supplies (key lists only, no personal data; §4.1 step 3). */
export interface LintFacts {
  readonly activeConsentIds: readonly string[];
  readonly gateKeys: readonly string[];
  readonly ledgerMetricKeys: readonly string[];
  readonly knownRoutes: readonly string[];
  readonly redirectFromPaths: readonly string[];
  readonly retiredRoutes: readonly string[];
  readonly namedLabOrgConsentNames: readonly string[];
}

export const EMPTY_FACTS: LintFacts = {
  activeConsentIds: [], gateKeys: [], ledgerMetricKeys: [], knownRoutes: [], redirectFromPaths: [],
  retiredRoutes: [], namedLabOrgConsentNames: [],
};

export interface LintSource {
  readonly sourcePath: string;
  readonly type: string;
  readonly audience: Audience;
  /** Parsed frontmatter. */
  readonly frontmatter: Readonly<Record<string, unknown>>;
  /** The MDX body without the frontmatter block. */
  readonly body: string;
}

function position(text: string, index: number): { line: number; column: number } {
  const before = text.slice(0, index);
  return { line: before.split('\n').length, column: index - before.lastIndexOf('\n') };
}

function finding(rule: LintRuleId, severity: 'error' | 'warning', body: string, index: number, match: string, message: string): LintFinding {
  const { line, column } = position(body, index);
  return { rule, severity, message, line, column, match };
}

// --- CNT-BANNED ---------------------------------------------------------------------------------------------------

export function lintBanned(src: LintSource): LintFinding[] {
  return lintBannedWords(src.body, { audience: src.audience }).map((f) => ({
    rule: 'CNT-BANNED' as const,
    severity: 'error' as const,
    message: f.useInstead === null ? `"${f.match}" is on the banned list (${f.termId}).` : `"${f.match}" is banned (${f.termId}); use "${f.useInstead}".`,
    line: f.line,
    column: f.column,
    match: f.match,
  }));
}

// --- CNT-PLACEHOLDER ---------------------------------------------------------------------------------------------

const PLACEHOLDERS: readonly RegExp[] = [
  /\[\s*(?:\.\.\.|…|TBD|TODO|tbd|todo|placeholder|x+|n+|ten|number)\s*\]/g,
  /\{\{[^}]*\}\}/g,
  /\bTBD\b/g,
  /\bLorem ipsum\b/gi,
  /\bFIXME\b/g,
];

export function lintPlaceholders(src: LintSource): LintFinding[] {
  const out: LintFinding[] = [];
  for (const pattern of PLACEHOLDERS) {
    for (const m of src.body.matchAll(pattern)) {
      out.push(finding('CNT-PLACEHOLDER', 'error', src.body, m.index, m[0], `Unresolved placeholder "${m[0]}" (S §0.3 build rule).`));
    }
  }
  return out;
}

// --- CNT-RAW-NUMBER ----------------------------------------------------------------------------------------------

/** Spans a number may sit in without being a statistic: the resolved embeds, code, and link targets. */
const ALLOWED_SPANS: readonly RegExp[] = [
  /<LedgerFigure[\s\S]*?\/>/g,
  /<BenchmarkTable[\s\S]*?\/>/g,
  /<PaySheet[\s\S]*?\/>/g,
  /<Parameter[\s\S]*?\/>/g,
  /```[\s\S]*?```/g,
  /`[^`\n]*`/g,
  /\]\([^)]*\)/g,
  /^---[\s\S]*?^---/gm,
];

/** Shapes that read as a date, a version, a clause number, a citation or an ordinary list ordinal, never a statistic. */
const NUMBER_EXCEPTIONS: readonly RegExp[] = [
  /^\d{4}-\d{2}-\d{2}$/,
  /^\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December)( \d{4})?$/,
  /^(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/,
  /^\d{4}$/,
  /^v\d+(\.\d+)*$/,
  /^§\s?\d+(\.\d+)*$/,
  /^C\d{1,2}$/,
  /^[A-Z]-\d{2}$/,
  /^\d+(\.\d+)*$/,
];

const STATISTIC_PATTERNS: readonly RegExp[] = [
  /\b\d+(?:[.,]\d+)?\s?%/g,
  /[£$€]\s?\d+(?:[.,]\d+)?(?:\s?(?:k|m|bn|million|billion))?/gi,
  /\b\d+(?:[.,]\d+)?\s?x\b/g,
  /\b\d{1,3}(?:,\d{3})+\b/g,
  /\b\d+(?:[.,]\d+)?\s+(?:practitioners?|experts?|labs?|clients?|projects?|briefs?|hours?|days?|weeks?|months?|reviews?|items?|appeals?|cases?)\b/gi,
];

function maskedBody(body: string): string {
  let masked = body;
  for (const span of ALLOWED_SPANS) {
    masked = masked.replace(span, (m) => ' '.repeat(m.length));
  }
  return masked;
}

export function lintRawNumbers(src: LintSource): LintFinding[] {
  const masked = maskedBody(src.body);
  const out: LintFinding[] = [];
  for (const pattern of STATISTIC_PATTERNS) {
    for (const m of masked.matchAll(pattern)) {
      const text = m[0].trim();
      if (NUMBER_EXCEPTIONS.some((e) => e.test(text))) continue;
      out.push(finding('CNT-RAW-NUMBER', 'error', src.body, m.index, text,
        `"${text}" reads as a statistic; publish it as a <LedgerFigure>, <BenchmarkTable> or <PaySheet> embed (C6, X11).`));
    }
  }
  return out;
}

// --- CNT-METRIC --------------------------------------------------------------------------------------------------

export function embeddedMetricKeys(body: string): string[] {
  const keys = new Set<string>();
  for (const m of body.matchAll(/<LedgerFigure[^>]*\bmetric=(?:"([^"]+)"|\{'([^']+)'\})/g)) {
    const key = m[1] ?? m[2];
    if (key) keys.add(key);
  }
  return [...keys];
}

export function lintMetrics(src: LintSource, facts: LintFacts): LintFinding[] {
  const out: LintFinding[] = [];
  for (const m of src.body.matchAll(/<LedgerFigure[^>]*\bmetric=(?:"([^"]+)"|\{'([^']+)'\})/g)) {
    const key = m[1] ?? m[2] ?? '';
    if (!facts.ledgerMetricKeys.includes(key)) {
      out.push(finding('CNT-METRIC', 'error', src.body, m.index, key, `Ledger metric "${key}" is not a published metric definition in 20.`));
    }
  }
  // X11 (35 R-030): a figure embed must carry a definition_ref the sync can record.
  for (const m of src.body.matchAll(/<(LedgerFigure|BenchmarkTable|PaySheet)\b[^>]*\/>/g)) {
    if (!/\bdefinitionRef=|\bdefinition_ref=|\bmetric=|\bbenchmark=/.test(m[0])) {
      out.push(finding('CNT-METRIC', 'error', src.body, m.index, m[0].slice(0, 40),
        'Every published figure carries a definition_ref: a metric key, a benchmark result or a datasheet field (35 R-030).'));
    }
  }
  return out;
}

// --- CNT-GATE ----------------------------------------------------------------------------------------------------

/**
 * Commitment phrases maintained with 25 (23 §4.1 step 2). A sentence containing one of these states a commitment,
 * so it belongs inside `<Gate commitment="C#">` with both variants.
 */
export const COMMITMENT_PHRASES: readonly RegExp[] = [
  /\bwind-down pay\b/i,
  /\bnever clawed back\b/i,
  /\bdecided within\b/i,
  /\bdays' notice\b/i,
  /\bdays of notice\b/i,
  /\bfull pay before removal\b/i,
  /\bwe always pay\b/i,
  /\bguaranteed\b/i,
  /\bno clawbacks?\b/i,
  /\bhuman review of every\b/i,
  /\bpaid for every (?:hour|minute)\b/i,
  /\bwe never (?:screenshot|record your screen|use webcam)/i,
];

export function gateBlocks(body: string): { index: number; raw: string; commitment: string | null; id: string | null; hasLive: boolean; hasPrelive: boolean }[] {
  const out = [];
  for (const m of body.matchAll(/<Gate\b([\s\S]*?)(?:\/>|>([\s\S]*?)<\/Gate>)/g)) {
    const attrs = m[1] ?? '';
    const inner = m[2] ?? '';
    out.push({
      index: m.index,
      raw: m[0],
      commitment: /commitment="([^"]+)"/.exec(attrs)?.[1] ?? null,
      id: /\bid="([^"]+)"/.exec(attrs)?.[1] ?? null,
      hasLive: /\blive=/.test(attrs) || /<Live>/.test(inner),
      hasPrelive: /\bprelive=/.test(attrs) || /<Prelive>/.test(inner),
    });
  }
  return out;
}

export function lintGates(src: LintSource, facts: LintFacts): LintFinding[] {
  const out: LintFinding[] = [];
  const blocks = gateBlocks(src.body);
  const gateSpans = blocks.map((b) => [b.index, b.index + b.raw.length] as const);
  for (const b of blocks) {
    if (b.commitment === null || !/^C([1-9]|1[0-9]|2[0-2])$/.test(b.commitment)) {
      out.push(finding('CNT-GATE', 'error', src.body, b.index, '<Gate>', 'A <Gate> names its commitment as C1–C22.'));
    }
    if (!b.hasLive || !b.hasPrelive) {
      out.push(finding('CNT-GATE', 'error', src.body, b.index, '<Gate>', 'A <Gate> needs both variants: live and prelive (CNT-GATE).'));
    }
    if (b.id !== null && facts.gateKeys.length > 0 && !facts.gateKeys.includes(`mdx:${b.id}`) && !facts.gateKeys.includes(b.id)) {
      out.push(finding('CNT-GATE', 'error', src.body, b.index, b.id, `Gate "${b.id}" is not in the copy-gate registry; the sync would reject this version.`));
    }
  }
  const masked = maskedBody(src.body);
  for (const phrase of COMMITMENT_PHRASES) {
    for (const m of masked.matchAll(new RegExp(phrase.source, `${phrase.flags.includes('g') ? phrase.flags : `${phrase.flags}g`}`))) {
      if (gateSpans.some(([from, to]) => m.index >= from && m.index < to)) continue;
      out.push(finding('CNT-GATE', 'error', src.body, m.index, m[0],
        `"${m[0]}" states a commitment; put the sentence in a <Gate commitment="C#"> with both variants (D-73).`));
    }
  }
  return out;
}

// --- CNT-CONSENT and CNT-CLIENT-NAME -----------------------------------------------------------------------------

export function frontmatterConsentIds(frontmatter: Readonly<Record<string, unknown>>): string[] {
  const raw = frontmatter['consent_ids'] ?? frontmatter['consentIds'];
  return Array.isArray(raw) ? raw.map((v) => String(v)) : [];
}

/** A named person: a frontmatter `people` entry, a `<Portrait>`, `<Quote>` or `<Video>` embed. */
export function namedPeople(src: LintSource): string[] {
  const names = new Set<string>();
  const people = src.frontmatter['people'];
  if (Array.isArray(people)) for (const p of people) names.add(String(typeof p === 'object' && p !== null ? (p as Record<string, unknown>)['name'] ?? '' : p));
  for (const m of src.body.matchAll(/<(?:Portrait|Quote|Video|Audio)\b[^>]*\bperson="([^"]+)"/g)) names.add(m[1] as string);
  names.delete('');
  return [...names];
}

export function lintConsent(src: LintSource, facts: LintFacts): LintFinding[] {
  const out: LintFinding[] = [];
  const declared = frontmatterConsentIds(src.frontmatter);
  const people = namedPeople(src);
  const mediaEmbeds = [...src.body.matchAll(/<(Portrait|Quote|Video|Audio)\b[^>]*>/g)];
  if ((people.length > 0 || mediaEmbeds.length > 0) && declared.length === 0) {
    out.push({ rule: 'CNT-CONSENT', severity: 'error', message: 'A named person, portrait, quote or video needs consent_ids in the frontmatter (C11).', line: 1, column: 1, match: people[0] ?? mediaEmbeds[0]?.[0] ?? '' });
  }
  for (const id of declared) {
    if (facts.activeConsentIds.length > 0 && !facts.activeConsentIds.includes(id)) {
      out.push({ rule: 'CNT-CONSENT', severity: 'error', message: `Consent ${id} is not active; the sync would refuse this version (CONTENT.CONSENT_INACTIVE).`, line: 1, column: 1, match: id });
    }
  }
  return out;
}

export function lintClientName(src: LintSource, facts: LintFacts): LintFinding[] {
  const out: LintFinding[] = [];
  const declared = frontmatterConsentIds(src.frontmatter);
  const clientNames = src.frontmatter['client_names'];
  const named = Array.isArray(clientNames) ? clientNames.map((v) => String(v)) : [];
  for (const m of src.body.matchAll(/<(?:ClientLogo|ClientName)\b[^>]*\bname="([^"]+)"/g)) named.push(m[1] as string);
  for (const name of [...new Set(named)]) {
    if (facts.namedLabOrgConsentNames.length > 0 && !facts.namedLabOrgConsentNames.includes(name)) {
      out.push({ rule: 'CNT-CLIENT-NAME', severity: 'error', message: `Client "${name}" has no active case_study_naming or client_logo consent (C13, D-74).`, line: 1, column: 1, match: name });
    }
  }
  if (named.length > 0 && declared.length === 0) {
    out.push({ rule: 'CNT-CLIENT-NAME', severity: 'error', message: 'Naming a client needs the consent id in the frontmatter (C13).', line: 1, column: 1, match: named[0] as string });
  }
  return out;
}

// --- CNT-FRONTMATTER ---------------------------------------------------------------------------------------------

const REQUIRED_FRONTMATTER: Readonly<Record<string, readonly string[]>> = {
  page: ['owner', 'review_by', 'audience', 'type'],
  field_page: ['owner', 'review_by', 'audience', 'type', 'field'],
  service_page: ['owner', 'review_by', 'audience', 'type'],
  story: ['owner', 'review_by', 'audience', 'type', 'consent_ids'],
  guide: ['owner', 'review_by', 'audience', 'type'],
  research_article: ['owner', 'review_by', 'audience', 'type', 'authors'],
  case_study: ['owner', 'review_by', 'audience', 'type', 'consent_ids'],
  press_release: ['owner', 'review_by', 'audience', 'type'],
  help_article: ['owner', 'review_by', 'audience', 'type', 'help_category'],
  faq_entry: ['owner', 'review_by', 'audience', 'type', 'help_category', 'faq_section'],
  ownership_disclosure: ['owner', 'review_by', 'audience', 'type'],
};

export function lintFrontmatter(src: LintSource): LintFinding[] {
  const required = REQUIRED_FRONTMATTER[src.type];
  if (required === undefined) {
    return [{ rule: 'CNT-FRONTMATTER', severity: 'error', message: `Unknown content type "${src.type}" (23 §2.2).`, line: 1, column: 1, match: src.type }];
  }
  return required
    .filter((key) => src.frontmatter[key] === undefined || src.frontmatter[key] === null || src.frontmatter[key] === '')
    .map((key) => ({ rule: 'CNT-FRONTMATTER' as const, severity: 'error' as const, message: `Frontmatter "${key}" is required for ${src.type}.`, line: 1, column: 1, match: key }));
}

// --- CNT-SLUG and CNT-LINKS --------------------------------------------------------------------------------------

export function lintSlug(src: LintSource, previous: { route: string | null; slug: string | null }, redirects: readonly { fromPath: string; toPath: string | null }[]): LintFinding[] {
  const route = String(src.frontmatter['route'] ?? '');
  if (previous.route === null || previous.route === route) return [];
  const redirected = redirects.some((r) => r.fromPath === previous.route && r.toPath === route);
  if (redirected) return [];
  return [{ rule: 'CNT-SLUG', severity: 'error', message: `The published route changed from ${previous.route} to ${route} without a redirect entry (CNT-5).`, line: 1, column: 1, match: route }];
}

export function internalLinks(body: string): { href: string; index: number }[] {
  const out: { href: string; index: number }[] = [];
  for (const m of body.matchAll(/\]\((\/[^)\s#]*)(?:#[^)\s]*)?\)/g)) out.push({ href: m[1] as string, index: m.index });
  for (const m of body.matchAll(/href="(\/[^"#]*)(?:#[^"]*)?"/g)) out.push({ href: m[1] as string, index: m.index });
  return out;
}

export function lintLinks(src: LintSource, facts: LintFacts): LintFinding[] {
  if (facts.knownRoutes.length === 0) return [];
  const out: LintFinding[] = [];
  for (const link of internalLinks(src.body)) {
    if (facts.retiredRoutes.includes(link.href)) {
      out.push(finding('CNT-LINKS', 'error', src.body, link.index, link.href, `${link.href} is retired; link to its successor.`));
      continue;
    }
    if (!facts.knownRoutes.includes(link.href) && !facts.redirectFromPaths.includes(link.href)) {
      out.push(finding('CNT-LINKS', 'error', src.body, link.index, link.href, `${link.href} is not a published route or a redirect.`));
    }
  }
  return out;
}

// --- CNT-A11Y ----------------------------------------------------------------------------------------------------

export function lintA11y(src: LintSource): LintFinding[] {
  const out: LintFinding[] = [];
  for (const m of src.body.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)) {
    if ((m[1] ?? '').trim().length === 0) {
      out.push(finding('CNT-A11Y', 'error', src.body, m.index, m[0].slice(0, 40), 'An image needs alt text that says what it shows (M-14 a11y).'));
    }
  }
  for (const m of src.body.matchAll(/<(Video|Audio)\b[^>]*>/g)) {
    if (!/\btranscript=/.test(m[0]) || !/\bcaptions=/.test(m[0])) {
      out.push(finding('CNT-A11Y', 'error', src.body, m.index, m[0].slice(0, 40), `A ${m[1]} needs a transcript and captions (WCAG; M-14, M-15).`));
    }
  }
  for (const m of src.body.matchAll(/<(?:Portrait|img)\b[^>]*>/g)) {
    if (!/\balt=/.test(m[0])) out.push(finding('CNT-A11Y', 'error', src.body, m.index, m[0].slice(0, 40), 'An image embed needs alt text.'));
  }
  // Heading order: never skip a level.
  let previous = 1;
  for (const m of src.body.matchAll(/^(#{1,6})\s+\S/gm)) {
    const level = (m[1] as string).length;
    if (level > previous + 1) {
      out.push(finding('CNT-A11Y', 'error', src.body, m.index, m[0].trim(), `Heading level ${level} follows level ${previous}; headings never skip a level.`));
    }
    previous = level;
  }
  for (const m of src.body.matchAll(/!\[[^\]]*\]\([^)]*\b(?:table|chart|graph)\b[^)]*\)/gi)) {
    out.push(finding('CNT-A11Y', 'error', src.body, m.index, m[0].slice(0, 40), 'Tables and charts are marked up, never shipped as images.'));
  }
  return out;
}

// --- CNT-LEGAL ---------------------------------------------------------------------------------------------------

export function lintLegal(src: LintSource): LintFinding[] {
  if (!String(src.frontmatter['route'] ?? '').startsWith('/legal') && src.frontmatter['legal_document_key'] === undefined) return [];
  const out: LintFinding[] = [];
  const summary = src.frontmatter['plain_summary'];
  const bullets = Array.isArray(summary) ? summary : [];
  if (bullets.length < 1 || bullets.length > 8) {
    out.push({ rule: 'CNT-LEGAL', severity: 'error', message: 'A legal document needs a plain summary of 1–8 bullets (S §0.3).', line: 1, column: 1, match: 'plain_summary' });
  }
  for (const key of ['version_label', 'effective_on', 'change_summary'] as const) {
    if (src.frontmatter[key] === undefined) {
      out.push({ rule: 'CNT-LEGAL', severity: 'error', message: `A legal document needs "${key}" in its frontmatter.`, line: 1, column: 1, match: key });
    }
  }
  if (!/\b(?:legal|privacy|security)@/.test(src.body)) {
    out.push({ rule: 'CNT-LEGAL', severity: 'error', message: 'A legal document needs a contact block with role addresses (S §0.3).', line: 1, column: 1, match: 'contact' });
  }
  const sections = [...src.body.matchAll(/^##\s+(\d+)\.\s+\S/gm)];
  if (sections.length === 0) {
    out.push({ rule: 'CNT-LEGAL', severity: 'error', message: 'A legal document has numbered sections with stable anchors.', line: 1, column: 1, match: 'sections' });
  }
  return out;
}

// --- CNT-CLAIMS --------------------------------------------------------------------------------------------------

/** Regulated-claim phrases (D-24, D-14): "we provide documentation that supports compliance; we never certify it". */
export const REGULATED_CLAIM_PATTERNS: readonly RegExp[] = [
  /\bcertif(?:y|ies|ied)\s+compliance\b/i,
  /\bSOC\s?2\s+(?:compliant|certified)\b/i,
  /\bISO\s?27001\s+(?:compliant|certified)\b/i,
  /\bGDPR\s+(?:compliant|certified)\b/i,
  /\bHIPAA\s+(?:compliant|certified)\b/i,
  /\bEU\s+AI\s+Act\s+(?:compliant|certified)\b/i,
  /\bfully\s+compliant\b/i,
  /\bguarantees?\s+compliance\b/i,
];

export function lintClaims(src: LintSource): LintFinding[] {
  const out: LintFinding[] = [];
  for (const pattern of REGULATED_CLAIM_PATTERNS) {
    for (const m of src.body.matchAll(new RegExp(pattern.source, `${pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`}`))) {
      out.push(finding('CNT-CLAIMS', 'error', src.body, m.index, m[0],
        `"${m[0]}" claims compliance; we provide documentation that supports compliance and never certify it (D-24).`));
    }
  }
  return out;
}

// --- CNT-READING (warning) ---------------------------------------------------------------------------------------

export function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length === 0) return 0;
  const groups = w.replace(/e$/, '').match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

/** Flesch–Kincaid grade level; the target for legal summaries is about grade 8 (23 §4.1). */
export function readingGrade(text: string): number {
  const sentences = Math.max(1, (text.match(/[.!?](?:\s|$)/g) ?? []).length);
  const words = text.trim().split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return 0;
  const sylls = words.reduce((n, w) => n + syllables(w), 0);
  return 0.39 * (words.length / sentences) + 11.8 * (sylls / words.length) - 15.59;
}

export function lintReading(src: LintSource, targetGrade: number): LintFinding[] {
  const summary = src.frontmatter['plain_summary'];
  const text = Array.isArray(summary) ? summary.map((b) => String(b)).join(' ') : String(src.frontmatter['summary'] ?? '');
  if (text.trim().length === 0) return [];
  const grade = readingGrade(text);
  if (grade <= targetGrade) return [];
  return [{ rule: 'CNT-READING', severity: 'warning', message: `The summary reads at about grade ${grade.toFixed(1)}; the target is grade ${targetGrade}.`, line: 1, column: 1, match: 'summary' }];
}

// --- The whole rule set ------------------------------------------------------------------------------------------

export interface LintOptions {
  readonly facts?: LintFacts;
  readonly previous?: { route: string | null; slug: string | null };
  readonly redirects?: readonly { fromPath: string; toPath: string | null }[];
  readonly readingTargetGrade?: number;
}

export function lintContentSource(src: LintSource, options: LintOptions = {}): LintFinding[] {
  const facts = options.facts ?? EMPTY_FACTS;
  return [
    ...lintFrontmatter(src),
    ...lintBanned(src),
    ...lintPlaceholders(src),
    ...lintRawNumbers(src),
    ...lintMetrics(src, facts),
    ...lintGates(src, facts),
    ...lintConsent(src, facts),
    ...lintClientName(src, facts),
    ...lintSlug(src, options.previous ?? { route: null, slug: null }, options.redirects ?? []),
    ...lintLinks(src, facts),
    ...lintA11y(src),
    ...lintLegal(src),
    ...lintClaims(src),
    ...lintReading(src, options.readingTargetGrade ?? 8),
  ];
}

/** The `lint_result` jsonb recorded on every document version (23 §2.2): rule → pass | warn | fail. */
export function lintReport(findings: readonly LintFinding[]): Record<string, 'pass' | 'warn' | 'fail'> {
  const report: Record<string, 'pass' | 'warn' | 'fail'> = {};
  for (const rule of LINT_RULE_IDS) {
    const mine = findings.filter((f) => f.rule === rule);
    report[rule] = mine.some((f) => f.severity === 'error') ? 'fail' : mine.length > 0 ? 'warn' : 'pass';
  }
  return report;
}

export function hasLintErrors(findings: readonly LintFinding[]): boolean {
  return findings.some((f) => f.severity === 'error');
}
