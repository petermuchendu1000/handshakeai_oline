/**
 * Template lint (22 §4.5): pure functions, so A-30, SaveTemplateDraft, the nightly drift job and `pnpm copy:lint`
 * run the same rules without a database (35 R-147). Rule IDs are stable; `LINT_RULE_VERSION` increments when the
 * list or a rule changes.
 */
import { lintBannedWords, lintPlaceholders, lintPretext, type Audience as LexiconAudience } from '@pantheons/lexicon';
import type { Channel, CatalogueType } from './catalogue';

export const LINT_RULE_VERSION = 1;

export type LintRuleId =
  | 'LINT-BANNED'
  | 'LINT-PRETEXT'
  | 'LINT-PLACEHOLDER'
  | 'LINT-REQUIRED-FACTS'
  | 'LINT-ONE-CTA'
  | 'LINT-LINK-HOST'
  | 'LINT-REMOTE-IMAGE'
  | 'LINT-GATE'
  | 'LINT-RAW-NUMBER'
  | 'LINT-CLIENT-NAME'
  | 'LINT-LOCK-SCREEN'
  | 'LINT-EMOJI'
  | 'LINT-LENGTH'
  | 'LINT-READING'
  | 'LINT-UNDECLARED';

export type LintSeverity = 'error' | 'warning';

export interface LintFinding {
  readonly rule: LintRuleId;
  readonly severity: LintSeverity;
  readonly field: 'subject' | 'preheader' | 'headline' | 'body' | 'cta' | 'facts' | 'declared';
  readonly message: string;
  readonly match?: string;
}

export interface TemplateDraft {
  readonly channel: Channel;
  readonly subject: string | null;
  readonly preheader: string | null;
  readonly headline: string | null;
  readonly body: string;
  readonly factsSpec: readonly { readonly label: string; readonly variable: string; readonly format?: string | undefined }[];
  readonly ctaLabel: string | null;
  readonly ctaRoute: string | null;
  readonly declaredVariables: Readonly<Record<string, string>>;
  readonly copyGateKeys: readonly string[];
}

export interface LintContext {
  readonly type: Pick<CatalogueType, 'key' | 'audience' | 'category' | 'requiredVariables' | 'isLockScreenPrivate' | 'commitments'>;
  /** Known in-app routes (`/settings/notifications`, `/offers/{offer_id}` …); a CTA route must match one. */
  readonly knownRoutes?: readonly string[];
}

export interface LintResult {
  readonly status: 'errors' | 'warnings' | 'pass';
  readonly findings: readonly LintFinding[];
  readonly ruleVersion: number;
}

/** Hosts a link may point to (S-24, S-29; LINT-LINK-HOST). */
export const ALLOWED_LINK_HOSTS: readonly string[] = ['pantheonsai.com', 'app.pantheonsai.com', 'labs.pantheonsai.com', 'status.pantheonsai.com', 'ops.pantheonsai.com'];

/** Sentences that state a commitment (maintained with 23): they must sit inside a copy gate (LINT-GATE). */
export const COMMITMENT_PHRASES: readonly RegExp[] = [
  /\bwe always pay\b/i,
  /\bpaid in full\b/i,
  /\bguarantee[sd]?\b/i,
  /\bwe promise\b/i,
  /\bnever (?:sold|licensed|used to train)\b/i,
  /\bwithin \{?[a-z_]+\}? (?:business )?(?:hours|days) (?:always|guaranteed)\b/i,
];

const VARIABLE = /\{([a-z][a-z0-9_]*)\}/g;
// Emoji and pictographs (S-24, S-29: no emoji in subjects or push text).
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{1F900}-\u{1F9FF}]/u;

export function variablesIn(text: string | null | undefined): string[] {
  if (!text) return [];
  return [...text.matchAll(VARIABLE)].map((m) => m[1] as string);
}

function lexiconAudience(audience: string): LexiconAudience {
  if (audience === 'lab_member') return 'lab';
  if (audience === 'staff') return 'staff';
  if (audience === 'visitor') return 'public';
  return 'practitioner';
}

function words(text: string): number {
  return text.split(/\s+/).filter((w) => w.length > 0).length;
}

/** Flesch reading ease approximation (LINT-READING warning below 50). */
export function readingEase(text: string): number {
  const plain = text.replace(VARIABLE, 'value').replace(/[*_#>[\]()]/g, ' ');
  const sentences = Math.max(1, (plain.match(/[.!?](\s|$)/g) ?? []).length);
  const ws = plain.split(/\s+/).filter((w) => /[a-z]/i.test(w));
  if (ws.length === 0) return 100;
  const syllables = ws.reduce((n, w) => n + Math.max(1, (w.toLowerCase().replace(/e\b/, '').match(/[aeiouy]+/g) ?? []).length), 0);
  return 206.835 - 1.015 * (ws.length / sentences) - 84.6 * (syllables / ws.length);
}

/** Markdown links `[label](url)` and bare URLs in a body. */
export function linksIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) out.push(m[1] as string);
  for (const m of text.matchAll(/(?<!\]\()\bhttps?:\/\/[^\s)]+/g)) out.push(m[0]);
  return out;
}

export function hostAllowed(url: string): boolean {
  if (url.startsWith('/')) return !url.startsWith('//');
  try {
    const parsed = new URL(url.replace(/\{[a-z0-9_]+\}/g, 'x'));
    return parsed.protocol === 'https:' && ALLOWED_LINK_HOSTS.includes(parsed.hostname);
  } catch {
    return false;
  }
}

/** A CTA route matches a known route pattern, treating `{var}` and `:param` as one path segment. */
export function routeMatches(route: string, known: readonly string[]): boolean {
  const norm = (r: string) => r.split('?')[0]!.replace(/\{[a-z0-9_]+\}/g, ':p').replace(/:[a-zA-Z]+/g, ':p');
  const target = norm(route);
  return known.some((k) => norm(k) === target);
}

export function lintTemplate(draft: TemplateDraft, context: LintContext): LintResult {
  const findings: LintFinding[] = [];
  const audience = lexiconAudience(context.type.audience);
  const standing = context.type.category === 'standing';
  const textFields: [LintFinding['field'], string | null][] = [
    ['subject', draft.subject],
    ['preheader', draft.preheader],
    ['headline', draft.headline],
    ['body', draft.body],
    ['cta', draft.ctaLabel],
    ['facts', draft.factsSpec.map((f) => f.label).join('\n')],
  ];

  for (const [field, text] of textFields) {
    if (!text) continue;
    for (const f of lintBannedWords(text, { audience, standing })) {
      findings.push({ rule: 'LINT-BANNED', severity: 'error', field, match: f.match, message: f.useInstead ? `Use "${f.useInstead}" instead of "${f.match}".` : `"${f.match}" is not in our lexicon.` });
    }
    for (const f of lintPlaceholders(text.replace(VARIABLE, ''))) {
      findings.push({ rule: 'LINT-PLACEHOLDER', severity: 'error', field, match: f.match, message: `Unresolved placeholder "${f.match}".` });
    }
    if (/\{\{[^}]*\}\}/.test(text)) findings.push({ rule: 'LINT-PLACEHOLDER', severity: 'error', field, message: 'Double-brace placeholders are not template variables.' });
  }

  // A §0.6 pretext words: practitioner-facing copy only, per block (paragraph).
  if (audience === 'practitioner' || audience === 'public') {
    for (const block of [draft.subject, draft.headline, draft.preheader, ...draft.body.split(/\n\s*\n/)]) {
      if (!block) continue;
      for (const f of lintPretext(block)) findings.push({ rule: 'LINT-PRETEXT', severity: 'error', field: 'body', match: f.match, message: `"${f.match}" needs an {evidence_list} or {reason_text} in the same paragraph.` });
    }
  }

  // Declared variables and the type's required facts.
  const used = new Set<string>([
    ...variablesIn(draft.subject), ...variablesIn(draft.preheader), ...variablesIn(draft.headline), ...variablesIn(draft.body),
    ...variablesIn(draft.ctaRoute), ...draft.factsSpec.map((f) => f.variable),
  ]);
  for (const v of used) {
    if (v === 'app_link') continue;
    if (!(v in draft.declaredVariables)) findings.push({ rule: 'LINT-UNDECLARED', severity: 'error', field: 'declared', match: v, message: `{${v}} is used but not declared.` });
  }
  for (const v of context.type.requiredVariables) {
    if (!used.has(v)) findings.push({ rule: 'LINT-REQUIRED-FACTS', severity: 'error', field: 'facts', match: v, message: `This notification type must state {${v}}.` });
  }

  // Exactly one CTA to a known in-app route (email and in-app).
  if (draft.channel === 'email' || draft.channel === 'in_app') {
    if (!draft.ctaLabel || !draft.ctaRoute) {
      findings.push({ rule: 'LINT-ONE-CTA', severity: 'error', field: 'cta', message: 'Email and in-app messages have exactly one call to action.' });
    } else if (!draft.ctaRoute.startsWith('/') || draft.ctaRoute.startsWith('//')) {
      findings.push({ rule: 'LINT-ONE-CTA', severity: 'error', field: 'cta', message: 'The call to action points to an in-app route starting with "/".' });
    } else if (context.knownRoutes && !routeMatches(draft.ctaRoute, context.knownRoutes)) {
      findings.push({ rule: 'LINT-ONE-CTA', severity: 'error', field: 'cta', match: draft.ctaRoute, message: `${draft.ctaRoute} is not a known page route.` });
    }
    const bodyLinks = linksIn(draft.body);
    if (bodyLinks.length > 0) findings.push({ rule: 'LINT-ONE-CTA', severity: 'error', field: 'body', message: 'Links in the body would add a second call to action; use the CTA.' });
  }
  for (const link of linksIn(draft.body)) {
    if (!hostAllowed(link)) findings.push({ rule: 'LINT-LINK-HOST', severity: 'error', field: 'body', match: link, message: `${link} is not one of our hosts.` });
  }
  if (draft.ctaRoute && !hostAllowed(draft.ctaRoute)) findings.push({ rule: 'LINT-LINK-HOST', severity: 'error', field: 'cta', match: draft.ctaRoute, message: 'The call to action leaves our hosts.' });

  // No images in a body: the wordmark lives in the shell (C9/C15, no pixels).
  if (/<\s*img|!\[/i.test(draft.body)) findings.push({ rule: 'LINT-REMOTE-IMAGE', severity: 'error', field: 'body', message: 'Images are not allowed in a template body.' });

  // Commitment-stating sentences must be gated.
  for (const phrase of COMMITMENT_PHRASES) {
    const m = phrase.exec(draft.body);
    if (m && draft.copyGateKeys.length === 0) findings.push({ rule: 'LINT-GATE', severity: 'error', field: 'body', match: m[0], message: `"${m[0]}" states a commitment; put it in a copy gate.` });
  }

  // Numbers come from facts (AP7).
  const bodyWithoutVars = draft.body.replace(VARIABLE, '');
  const digits = bodyWithoutVars.match(/\d+/);
  if (digits) findings.push({ rule: 'LINT-RAW-NUMBER', severity: 'warning', field: 'body', match: digits[0], message: 'Numbers should come from facts, not the text.' });

  // C13 client name only behind the release flag.
  if (used.has('client_name') && !('client_name_releasable' in draft.declaredVariables)) {
    findings.push({ rule: 'LINT-CLIENT-NAME', severity: 'error', field: 'body', message: '{client_name} needs the client_name_releasable guard (C13); use {client_sector}.' });
  }

  // Lock-screen privacy for push and SMS.
  if ((draft.channel === 'push' || draft.channel === 'sms') && context.type.isLockScreenPrivate) {
    const vars = variablesIn(draft.body).filter((v) => v !== 'app_link');
    if (vars.length > 0) findings.push({ rule: 'LINT-LOCK-SCREEN', severity: 'error', field: 'body', match: vars.join(', '), message: 'Lock-screen text says only that there is a notice.' });
  }

  if ((draft.subject && EMOJI.test(draft.subject)) || ((draft.channel === 'push' || draft.channel === 'sms') && EMOJI.test(draft.body))) {
    findings.push({ rule: 'LINT-EMOJI', severity: 'error', field: draft.subject && EMOJI.test(draft.subject) ? 'subject' : 'body', message: 'No emoji in subjects or push text.' });
  }

  if (draft.channel === 'email' && words(draft.body) > 120) findings.push({ rule: 'LINT-LENGTH', severity: 'warning', field: 'body', message: 'Keep the body under 120 words.' });
  if ((draft.channel === 'push' || draft.channel === 'sms') && draft.body.length > 90) findings.push({ rule: 'LINT-LENGTH', severity: 'warning', field: 'body', message: 'Push and SMS text is at most 90 characters.' });
  if (draft.channel === 'email' && draft.factsSpec.length > 0 && (draft.factsSpec.length < 2 || draft.factsSpec.length > 5)) {
    findings.push({ rule: 'LINT-LENGTH', severity: 'warning', field: 'facts', message: 'An email facts box has 2 to 5 rows.' });
  }
  if (readingEase(draft.body) < 50) findings.push({ rule: 'LINT-READING', severity: 'warning', field: 'body', message: 'The body reads harder than our target.' });

  const status = findings.some((f) => f.severity === 'error') ? 'errors' : findings.length > 0 ? 'warnings' : 'pass';
  return { status, findings, ruleVersion: LINT_RULE_VERSION };
}

/** `lint_result` column form: rule ID → worst severity with the findings. */
export function lintResultJson(result: LintResult): Record<string, { severity: LintSeverity; findings: LintFinding[] }> {
  const out: Record<string, { severity: LintSeverity; findings: LintFinding[] }> = {};
  for (const f of result.findings) {
    const entry = (out[f.rule] ??= { severity: f.severity, findings: [] });
    if (f.severity === 'error') entry.severity = 'error';
    entry.findings.push(f);
  }
  return out;
}
