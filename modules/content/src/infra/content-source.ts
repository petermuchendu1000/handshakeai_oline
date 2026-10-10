/**
 * `ContentSourcePort` over the legal catalogue the release ships (23 §8).
 *
 * The port's contract is "the rendered body of a legal version matched by `sourceSha256`". Matching by hash is the
 * point, not an implementation detail: 14 offers a signature only when the text it is about to show hashes to the
 * value pinned on the offer, so a release whose catalogue no longer matches the published version must answer
 * NOTHING rather than a body that differs from the one that was signed (C19, C3). A mismatch is therefore null,
 * and `GetLegalDocumentText` turns that into `CONTENT.LEGAL_TEXT_UNAVAILABLE` and the page says so.
 *
 * The catalogue is injected rather than read from disk: the app already imports those JSON files, and this runs on
 * Workers where there is no filesystem.
 */
import type { ContentSourceEntry, ContentSourcePort } from '../domain/ports';
import { diffLegalDocuments } from '../domain/legal-diff';
import { canonicalLegalText, renderLegalHtml, type LegalSource } from '../domain/legal-render';

/** Every legal version the release carries, keyed by document key then version label. */
export interface LegalCatalogue {
  readonly documents: readonly { readonly source: LegalSource; readonly sourcePath: string }[];
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The hash a publisher records as `legal_document_versions.source_sha256` for this source. */
export function legalSourceSha256(source: LegalSource): Promise<string> {
  return sha256Hex(canonicalLegalText(source));
}

export function catalogueContentSource(catalogue: LegalCatalogue): ContentSourcePort {
  const find = (documentKey: string, versionLabel: string) =>
    catalogue.documents.find((d) => d.source.key === documentKey && d.source.versionLabel === versionLabel);

  return {
    async legalText(input): Promise<ContentSourceEntry | null> {
      const entry = find(input.documentKey, input.versionLabel);
      if (entry === undefined) return null;
      const sha256 = await legalSourceSha256(entry.source);
      // The release must carry the very text that was published; anything else is not this version.
      if (sha256 !== input.sourceSha256) return null;
      return { sourcePath: entry.sourcePath, sha256, html: renderLegalHtml(entry.source) };
    },

    async legalDiff(input) {
      const from = find(input.documentKey, input.fromVersionLabel);
      const to = find(input.documentKey, input.toVersionLabel);
      if (from === undefined || to === undefined) return Promise.resolve(null);
      const diff = diffLegalDocuments(from.source, to.source);
      // The artefact is computed from the two sources; no file is stored for it (23 §4.4: hashes only).
      return Promise.resolve({ sections: diff.sections, fileId: null });
    },
  };
}
