/**
 * Rendering (22 §4.1 step 3, §4.2, S-24). Pure: a published template version plus facts → the parts stored in
 * `comms.message_bodies` (subject, preheader, plain text, inner HTML, rendered facts). The S-24 email shell wraps the
 * stored HTML at send time with the per-message parts (MSG reference, preferences and unsubscribe links), so the
 * stored body and its hash are the same for the Decision Record snapshot and the message (COM-3).
 */
import type { Category, Channel } from './catalogue';
import { variablesIn } from './lint';

export type FactFormat = 'text' | 'date' | 'datetime' | 'money' | 'number' | 'count';

export interface FactSpecRow {
  readonly label: string;
  readonly variable: string;
  readonly format?: FactFormat | undefined;
}

export interface RenderableVersion {
  readonly channel: Channel;
  readonly subject: string | null;
  readonly preheader: string | null;
  readonly headline: string | null;
  readonly bodySource: string;
  readonly factsSpec: readonly FactSpecRow[];
  readonly ctaLabel: string | null;
  readonly ctaRoute: string | null;
}

export type FactValue =
  | string
  | number
  | boolean
  | null
  | {
      readonly amountMinor?: string | number;
      readonly amount_minor?: string | number;
      readonly currency: string;
    };

export interface RenderInput {
  readonly version: RenderableVersion;
  readonly facts: Readonly<Record<string, FactValue | undefined>>;
  readonly locale: string;
  readonly timeZone: string;
  /** Host the CTA opens on (`https://app.pantheonsai.com`). */
  readonly origin: string;
  readonly factsAsOf: string;
  /** Values substituted for sign-in templates and never persisted (COM-14). */
  readonly secrets?: Readonly<Record<string, string>>;
}

export interface RenderedFactRow {
  readonly label: string;
  readonly value: string;
}

export interface RenderedMessage {
  readonly subject: string | null;
  readonly preheader: string | null;
  readonly headline: string | null;
  readonly textBody: string;
  readonly htmlBody: string | null;
  readonly facts: readonly RenderedFactRow[];
  readonly ctaLabel: string | null;
  readonly ctaUrl: string | null;
  readonly targetRoute: string | null;
  readonly factsAsOf: string;
}

export class MissingFactError extends Error {
  override readonly name = 'MissingFactError';
  constructor(readonly variable: string) {
    super(`COMMS.FACTS_UNAVAILABLE: {${variable}}`);
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function minorToMajor(minor: string | number, currency: string): number {
  const digits = ['JPY', 'KRW', 'VND', 'CLP', 'ISK'].includes(currency) ? 0 : 2;
  return Number(minor) / 10 ** digits;
}

/** Formats one fact; dates are absolute and in the recipient's zone (P5: no countdowns). */
export function formatFact(
  value: FactValue | undefined,
  format: FactFormat | undefined,
  locale: string,
  timeZone: string,
): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') {
    const minor = value.amountMinor ?? value.amount_minor ?? 0;
    return new Intl.NumberFormat(locale, { style: 'currency', currency: value.currency }).format(
      minorToMajor(minor, value.currency),
    );
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (format === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const day = value.length === 10 ? `${value}T12:00:00Z` : value;
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: value.length === 10 ? 'UTC' : timeZone,
    }).format(new Date(day));
  }
  if (format === 'datetime' && typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    const d = new Date(value);
    const date = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone,
    }).format(d);
    const time = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
      timeZoneName: 'short',
    }).format(d);
    return `${date}, ${time}`;
  }
  if ((format === 'number' || format === 'count') && typeof value === 'number')
    return new Intl.NumberFormat(locale).format(value);
  return String(value);
}

/** Fills `{var}`; a variable the facts do not carry fails the render (never send without facts, 22 §8). */
export function fill(
  text: string,
  values: Readonly<Record<string, string>>,
  escape: (s: string) => string = (s) => s,
): string {
  return text.replace(/\{([a-z][a-z0-9_]*)\}/g, (_m, name: string) => {
    const v = values[name];
    if (v === undefined) throw new MissingFactError(name);
    return escape(v);
  });
}

/** The restricted Markdown subset (paragraphs, `- ` lists, `**bold**`) to HTML; text is escaped first. */
export function markdownToHtml(source: string): string {
  const blocks = source.trim().split(/\n\s*\n/);
  return blocks
    .map((block) => {
      const lines = block.split('\n');
      const inline = (s: string) =>
        escapeHtml(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      if (lines.every((l) => /^\s*-\s+/.test(l))) {
        return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*-\s+/, ''))}</li>`).join('')}</ul>`;
      }
      return `<p>${lines.map(inline).join('<br>')}</p>`;
    })
    .join('\n');
}

export function markdownToText(source: string): string {
  return source
    .trim()
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/^\s*-\s+/gm, '• ');
}

/** Renders one template version with facts (22 §4.1 step 3). Throws MissingFactError when a variable has no fact. */
export function renderMessage(input: RenderInput): RenderedMessage {
  const { version, locale, timeZone } = input;
  const formats = new Map(version.factsSpec.map((f) => [f.variable, f.format]));
  const values: Record<string, string> = {};
  const all = new Set([
    ...variablesIn(version.subject),
    ...variablesIn(version.preheader),
    ...variablesIn(version.headline),
    ...variablesIn(version.bodySource),
    ...variablesIn(version.ctaRoute),
    ...version.factsSpec.map((f) => f.variable),
  ]);
  for (const name of all) {
    const secret = input.secrets?.[name];
    if (secret !== undefined) {
      values[name] = secret;
      continue;
    }
    if (name === 'app_link') {
      values[name] = input.origin;
      continue;
    }
    if (!(name in input.facts) || input.facts[name] === undefined) throw new MissingFactError(name);
    values[name] = formatFact(input.facts[name], formats.get(name), locale, timeZone);
  }
  const route = version.ctaRoute
    ? fill(
        version.ctaRoute,
        Object.fromEntries(Object.entries(values).map(([k, v]) => [k, encodeURIComponent(v)])),
      )
    : null;
  const facts = version.factsSpec.map((f) => ({ label: f.label, value: values[f.variable] ?? '' }));
  const subject = version.subject ? fill(version.subject, values) : null;
  const preheader = version.preheader ? fill(version.preheader, values) : null;
  const headline = version.headline ? fill(version.headline, values) : null;
  const bodyText = markdownToText(fill(version.bodySource, values));
  const ctaUrl = route ? `${input.origin}${route}` : null;
  const textParts = [
    headline,
    facts.map((f) => `${f.label}: ${f.value}`).join('\n'),
    bodyText,
    version.ctaLabel && ctaUrl ? `${version.ctaLabel}: ${ctaUrl}` : null,
  ].filter((p): p is string => typeof p === 'string' && p.length > 0);
  const textBody = textParts.join('\n\n');
  const htmlBody =
    version.channel === 'email'
      ? [
          headline ? `<h1 class="pa-h">${escapeHtml(headline)}</h1>` : '',
          facts.length > 0
            ? `<table class="pa-facts" role="presentation">${facts.map((f) => `<tr><th scope="row">${escapeHtml(f.label)}</th><td>${escapeHtml(f.value)}</td></tr>`).join('')}</table>`
            : '',
          `<div class="pa-body">${markdownToHtml(fill(version.bodySource, values))}</div>`,
          version.ctaLabel && ctaUrl
            ? `<p class="pa-cta"><a class="pa-btn" href="${escapeHtml(ctaUrl)}">${escapeHtml(version.ctaLabel)}</a></p><p class="pa-url">${escapeHtml(ctaUrl)}</p>`
            : '',
        ]
          .filter((s) => s.length > 0)
          .join('\n')
      : null;
  return {
    subject,
    preheader,
    headline,
    textBody,
    htmlBody,
    facts,
    ctaLabel: version.ctaLabel,
    ctaUrl,
    targetRoute: route,
    factsAsOf: input.factsAsOf,
  };
}

/** Lowercase hex SHA-256 (WebCrypto; no I/O). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Canonical JSON: sorted keys, no whitespace (00 §7.3). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** `message_bodies.body_sha256` over the stored columns. */
export function bodyHash(
  m: Pick<RenderedMessage, 'subject' | 'preheader' | 'textBody' | 'htmlBody' | 'facts'>,
): Promise<string> {
  return sha256Hex(
    canonicalJson({
      subject: m.subject,
      preheader: m.preheader,
      text_body: m.textBody,
      html_body: m.htmlBody,
      facts: m.facts,
    }),
  );
}

// ---- S-24 email shell ---------------------------------------------------------------------------------------

export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  action_needed: 'Action needed',
  pay: 'Pay',
  standing: 'Standing',
  engagements: 'Engagement',
  offers_and_briefs: 'Offers and briefs',
  referrals: 'Referrals',
  product_news: 'News',
  security: 'Security',
  account: 'Application',
  support: 'Support',
  lab_delivery: 'Delivery',
  lab_quality: 'Quality',
  lab_security: 'Security',
  lab_billing: 'Billing',
  lab_project: 'Project',
  staff_alert: 'Ops alert',
};

export interface ShellInput {
  readonly body: Pick<RenderedMessage, 'subject' | 'preheader' | 'textBody' | 'htmlBody'>;
  readonly category: Category;
  readonly messageRef: string;
  readonly mood: 'paper' | 'lab_dark';
  /** "Because you have an active engagement" style line. */
  readonly why: string;
  readonly preferencesUrl: string;
  /** Non-rights messages only (RFC 8058 header pair is added by the sender). */
  readonly unsubscribeUrl: string | null;
  readonly isRights: boolean;
  /** "Questions? Reply to this email: a person reads replies" only when a reply route exists (S-24 item 8). */
  readonly replyable: boolean;
  readonly contactUrl: string;
  readonly appHost: string;
  readonly entityLine: string;
}

/** The full email (S-24 anatomy items 1–9): wraps a stored body with per-message parts. */
export function wrapEmail(input: ShellInput): { html: string; text: string } {
  const { body } = input;
  const genuine = `We will never ask for your password, bank details or ID documents by email. You can always reach this information by signing in at ${input.appHost}.`;
  const human = input.replyable
    ? 'Questions? Reply to this email: a person reads replies.'
    : `Questions? Contact a person: ${input.contactUrl}`;
  const rightsNote = input.isRights
    ? 'This message is about your rights on our platform, so it cannot be switched off. You can add channels in your notification settings.'
    : null;
  const label = CATEGORY_LABELS[input.category];
  const dark = input.mood === 'lab_dark';
  // The Walden brand palette as LITERALS, because an email cannot rely on CSS custom properties:
  // Outlook's Word engine drops `var()` outright and several clients rewrite colours they cannot
  // resolve. Each value below is the hex of a named token in `@pantheons/ui` (tokens/color.ts,
  // which records where each one comes from in Walden's own CSS), and
  // `apps/web/test/design-tokens.test.ts` fails if any of them stops matching its token — before
  // this change the email shell carried a THIRD palette that matched neither the product nor
  // Walden (`#f6f4ef` paper, `#1d3557` buttons, `#d9d4c7` borders), and nothing could notice.
  // The face stacks are Walden's own fallbacks (`Helvetica, Arial` and `Times`): Mulish and Noto
  // Serif are not installed on a mail client, so the fallback IS the stack that renders.
  const css = `body{margin:0;padding:0;background:${dark ? '#00131c' : '#faf8f6'};color:${dark ? '#faf8f6' : '#1a1a1a'};font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5}
.pa-wrap{max-width:600px;margin:0 auto;padding:24px}
.pa-card{background:${dark ? '#001c2a' : '#ffffff'};border:1px solid ${dark ? '#004466' : '#cccccc'};padding:24px}
.pa-top{display:flex;justify-content:space-between;font-size:14px;margin-bottom:16px}
.pa-mark{font-weight:bold;letter-spacing:0.02em}
.pa-cat{font-size:13px}
.pa-h{font-family:Times,'Noto Serif',serif;font-size:24px;line-height:1.5;margin:0 0 16px;color:${dark ? '#0098e2' : '#00334c'}}
.pa-facts{width:100%;border-collapse:collapse;background:${dark ? '#002639' : '#eef4f5'};border:1px solid ${dark ? '#004466' : '#cccccc'};margin:0 0 16px}
.pa-facts th,.pa-facts td{padding:8px 12px;text-align:left;vertical-align:top;font-size:15px}
.pa-facts td{font-family:'JetBrains Mono',Menlo,monospace}
.pa-btn{display:inline-block;background:#fdb71a;color:#00334c;text-decoration:none;padding:12px 32px;min-height:20px;font-weight:bold;border-radius:48px}
.pa-url{font-size:13px;word-break:break-all}
.pa-small{font-size:13px;color:${dark ? '#9498a1' : '#5a5d66'}}
@media (prefers-color-scheme: dark){body{background:#00131c;color:#faf8f6}.pa-card{background:#001c2a;border-color:#004466}.pa-h{color:#0098e2}.pa-facts{background:#002639;border-color:#004466}.pa-small{color:#9498a1}}
@media (max-width:480px){.pa-btn{display:block;text-align:center}.pa-facts th,.pa-facts td{display:block}}`;
  const footer = [
    `Reference ${escapeHtml(input.messageRef)}`,
    escapeHtml(input.why),
    `<a href="${escapeHtml(input.preferencesUrl)}">Notification settings</a>`,
    input.unsubscribeUrl
      ? `<a href="${escapeHtml(input.unsubscribeUrl)}">Turn off these emails</a>`
      : null,
    rightsNote ? escapeHtml(rightsNote) : null,
    escapeHtml(input.entityLine),
  ]
    .filter((s): s is string => s !== null)
    .join('<br>');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${escapeHtml(body.subject ?? 'Pantheons AI')}</title><style>${css}</style></head>
<body><div role="article" aria-roledescription="email" lang="en" class="pa-wrap">
<span style="display:none;max-height:0;overflow:hidden">${escapeHtml(body.preheader ?? '')}</span>
<div class="pa-card">
<div class="pa-top"><span class="pa-mark">Pantheons AI</span><span class="pa-cat">${escapeHtml(label)}</span></div>
${body.htmlBody ?? `<div class="pa-body">${escapeHtml(body.textBody)}</div>`}
<p class="pa-small">${escapeHtml(genuine)}</p>
<p class="pa-small">${escapeHtml(human)}</p>
</div>
<p class="pa-small">${footer}</p>
</div></body></html>`;
  const text = [
    `Pantheons AI · ${label}`,
    body.textBody,
    genuine,
    human,
    `Reference ${input.messageRef}`,
    input.why,
    `Notification settings: ${input.preferencesUrl}`,
    input.unsubscribeUrl ? `Turn off these emails: ${input.unsubscribeUrl}` : null,
    rightsNote,
    input.entityLine,
  ]
    .filter((s): s is string => s !== null)
    .join('\n\n');
  return { html, text };
}

/** The in-app card (E-55): title states the fact, summary is the preheader. */
export function inAppCard(m: RenderedMessage): { title: string; summary: string | null } {
  const title = (m.headline ?? m.subject ?? m.textBody).slice(0, 140);
  const summary = m.preheader ? m.preheader.slice(0, 280) : null;
  return { title, summary };
}

/** Synthetic preview facts (A-30 preview, SendTestMessage): clearly sample values, never real data. */
export function sampleFacts(declared: Readonly<Record<string, string>>): Record<string, FactValue> {
  const out: Record<string, FactValue> = {};
  for (const [name, format] of Object.entries(declared)) {
    if (format === 'date') out[name] = '2026-10-16';
    else if (format === 'datetime') out[name] = '2026-10-16T09:00:00.000Z';
    else if (format === 'money') out[name] = { amountMinor: 124000, currency: 'USD' };
    else if (format === 'count' || format === 'number') out[name] = 12;
    else out[name] = `Sample ${name.replace(/_/g, ' ')}`;
  }
  return out;
}
