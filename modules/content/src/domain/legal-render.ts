/**
 * Canonical rendering and hashing of a legal document version (23 §2.2 `source_sha256`, §4.4, §5.2
 * `GetLegalDocumentText`). Pure: no I/O, no clock.
 *
 * Why this exists. 14's `GetSigningDocuments` (E-18) offers a signature only when the text it is about to show
 * hashes to the value pinned on the offer (C19: you sign the version you were shown, C3: a change is never
 * retroactive). That needs two things the registry cannot hold: the rendered body, and a hash of the exact text.
 * 23's architecture names MDX as the source format (02 row 27), but the published legal set is a structured
 * catalogue with stable section anchors, which is strictly easier to render and to diff than prose. This module
 * therefore renders the structure itself; an MDX adapter can replace `LegalSource` later without touching the port.
 *
 * Two rules make the hash safe to pin a signature to:
 *
 *   1. **Gated copy renders its PRE-LIVE variant.** A `<Gate>` picks live or pre-live from 25's claimability, which
 *      changes over time. Hashing the live variant would move the hash whenever a commitment was claimed or
 *      revoked, and every pinned signature in 14 would read as "This document changed". Pre-live is also the
 *      fail-closed variant (AP11), so the canonical text never claims more than is true.
 *   2. **The canonical string is independent of the HTML.** It is a normalised outline of the document, so a
 *      change to markup or class names never invalidates a signature, while any change to words, order, anchors
 *      or version metadata does.
 */

export type LegalText =
  | string
  | { readonly gate: readonly string[]; readonly key: string; readonly live: string; readonly prelive: string }
  /** A sentence that changes at launch: hashed and rendered as its pre-launch wording (rule 1 above). */
  | { readonly launch: string; readonly live: string; readonly prelaunch: string };

export type LegalBlock =
  | { readonly p: LegalText }
  | { readonly h3: string }
  | { readonly list: readonly LegalText[]; readonly ordered?: boolean }
  | { readonly aside: LegalText }
  | { readonly callout: { readonly title?: string; readonly body: readonly LegalText[] } }
  | { readonly table: { readonly caption: LegalText; readonly head: readonly string[]; readonly rows: readonly (readonly LegalText[])[] } }
  | { readonly dl: readonly { readonly term: string; readonly def: LegalText }[] }
  | { readonly links: readonly { readonly href: string; readonly label: string }[] };

export interface LegalSource {
  readonly key: string;
  readonly title: string;
  readonly versionLabel: string;
  readonly plainSummary: readonly LegalText[];
  readonly changeSummary: string;
  readonly sections: readonly {
    readonly id: string;
    readonly title: string;
    readonly plain?: LegalText;
    readonly blocks: readonly LegalBlock[];
  }[];
  readonly contact: { readonly role: string; readonly email: string };
}

/**
 * The text a two-variant value contributes to canonical legal copy: always the variant the site shows before
 * anything flips (rule 1 above). A gate contributes its pre-live wording and a launch pair its pre-launch
 * wording, so neither a claimed commitment nor a preview build can move a hash a signature is pinned to.
 */
export function plainText(value: LegalText): string {
  if (typeof value === 'string') return value;
  return 'launch' in value ? value.prelaunch : value.prelive;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function renderBlock(block: LegalBlock): string {
  if ('p' in block) return `<p>${escapeHtml(plainText(block.p))}</p>`;
  if ('h3' in block) return `<h3>${escapeHtml(block.h3)}</h3>`;
  if ('list' in block) {
    const tag = block.ordered === true ? 'ol' : 'ul';
    return `<${tag}>${block.list.map((i) => `<li>${escapeHtml(plainText(i))}</li>`).join('')}</${tag}>`;
  }
  // The plain-language aside beside a clause (S §0.3 item 4) is part of the document people read, so it is part of
  // the text they sign; it is marked so a reader can tell it from the clause itself.
  if ('aside' in block) return `<aside class="legal-plain">${escapeHtml(plainText(block.aside))}</aside>`;
  if ('callout' in block) {
    const title = block.callout.title === undefined ? '' : `<p class="legal-callout__title">${escapeHtml(block.callout.title)}</p>`;
    return `<div class="legal-callout">${title}${block.callout.body.map((b) => `<p>${escapeHtml(plainText(b))}</p>`).join('')}</div>`;
  }
  if ('table' in block) {
    const head = block.table.head.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join('');
    const rows = block.table.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(plainText(c))}</td>`).join('')}</tr>`).join('');
    return `<table><caption>${escapeHtml(plainText(block.table.caption))}</caption><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  }
  if ('dl' in block) {
    return `<dl>${block.dl.map((e) => `<dt>${escapeHtml(e.term)}</dt><dd>${escapeHtml(plainText(e.def))}</dd>`).join('')}</dl>`;
  }
  return `<ul class="legal-links">${block.links.map((l) => `<li><a href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a></li>`).join('')}</ul>`;
}

/** The rendered body `GetLegalDocumentText` returns. Sections keep their anchors, so `?v=` deep links still work. */
export function renderLegalHtml(doc: LegalSource): string {
  const summary = doc.plainSummary.map((b) => `<li>${escapeHtml(plainText(b))}</li>`).join('');
  const sections = doc.sections
    .map((section) => {
      const plain = section.plain === undefined ? '' : `<aside class="legal-plain">${escapeHtml(plainText(section.plain))}</aside>`;
      return `<section id="${escapeHtml(section.id)}"><h2>${escapeHtml(section.title)}</h2>${plain}${section.blocks.map(renderBlock).join('')}</section>`;
    })
    .join('');
  return [
    `<article class="legal-document" data-document-key="${escapeHtml(doc.key)}" data-version-label="${escapeHtml(doc.versionLabel)}">`,
    `<h1>${escapeHtml(doc.title)}</h1>`,
    `<div class="legal-summary"><h2>In plain words</h2><ul>${summary}</ul></div>`,
    sections,
    `<footer class="legal-contact"><p>${escapeHtml(doc.contact.role)}: <a href="mailto:${escapeHtml(doc.contact.email)}">${escapeHtml(doc.contact.email)}</a></p></footer>`,
    '</article>',
  ].join('');
}

function blockOutline(block: LegalBlock): string[] {
  if ('p' in block) return [`p:${plainText(block.p)}`];
  if ('h3' in block) return [`h3:${block.h3}`];
  if ('list' in block) return [`list:${block.ordered === true ? 'ordered' : 'unordered'}`, ...block.list.map((i) => `li:${plainText(i)}`)];
  if ('aside' in block) return [`aside:${plainText(block.aside)}`];
  if ('callout' in block) return [`callout:${block.callout.title ?? ''}`, ...block.callout.body.map((b) => `callout-p:${plainText(b)}`)];
  if ('table' in block) {
    return [
      `table:${block.table.caption}`,
      ...block.table.head.map((h) => `th:${h}`),
      ...block.table.rows.flatMap((r, i) => r.map((c) => `td:${i}:${plainText(c)}`)),
    ];
  }
  if ('dl' in block) return block.dl.flatMap((e) => [`dt:${e.term}`, `dd:${plainText(e.def)}`]);
  return block.links.map((l) => `link:${l.href}:${l.label}`);
}

/**
 * The exact string that is hashed into `source_sha256` and compared against 14's pinned hash. One normalised line
 * per element: whitespace collapsed so reflowing a paragraph in the source does not read as a change of terms,
 * but any change to a word, an order, an anchor, the version label or the contact does.
 */
export function canonicalLegalText(doc: LegalSource): string {
  const lines = [
    `key:${doc.key}`,
    `version:${doc.versionLabel}`,
    `title:${doc.title}`,
    `change:${doc.changeSummary}`,
    ...doc.plainSummary.map((b) => `summary:${plainText(b)}`),
    ...doc.sections.flatMap((section) => [
      `section:${section.id}:${section.title}`,
      ...(section.plain === undefined ? [] : [`section-plain:${plainText(section.plain)}`]),
      ...section.blocks.flatMap(blockOutline),
    ]),
    `contact:${doc.contact.role}:${doc.contact.email}`,
  ];
  return lines.map((line) => line.replace(/\s+/g, ' ').trim()).join('\n');
}
