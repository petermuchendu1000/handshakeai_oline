/**
 * Ports used by module 23 only (23 §8). Implemented in `infra/`, supplied by `apps/web/src/server/content-runtime.ts`
 * (the composition root owns that file). Each port fails closed: when it is not configured the query or flow that
 * needs it answers `CONTENT.DEPENDENCY_UNAVAILABLE` rather than guessing.
 */

/** The published text of one content source file, as the deployed bundle carries it (23 §4.1). */
export interface ContentSourceEntry {
  readonly sourcePath: string;
  readonly sha256: string;
  readonly html: string;
}

/**
 * `ContentSourcePort` (23 §8): reads MDX source text from the release. The MDX adapter reads the deployed bundle;
 * a Payload adapter replaces it later without changing the rest of the pipeline (02 row 27).
 */
export interface ContentSourcePort {
  /** The rendered body of a legal document version, by its source hash. Null when the release does not carry it. */
  legalText(input: { readonly documentKey: string; readonly versionLabel: string; readonly sourceSha256: string }): Promise<ContentSourceEntry | null>;
  /** The precomputed diff artefact between two legal versions (§4.4), built at deploy time. */
  legalDiff(input: { readonly documentKey: string; readonly fromVersionLabel: string; readonly toVersionLabel: string }): Promise<{
    readonly sections: readonly { readonly anchor: string; readonly title: string; readonly change: 'added' | 'removed' | 'changed' | 'unchanged' }[];
    readonly fileId: string | null;
  } | null>;
}

/** `CacheRevalidator` (23 §8): ISR tag invalidation on Cloudflare Workers / OpenNext. */
export interface CacheRevalidator {
  revalidateTags(tags: readonly string[]): Promise<void>;
}

/** `BotCheck` (23 §8): Cloudflare Turnstile on public forms. A failure shows retry, never a silent drop. */
export interface BotCheck {
  verify(token: string | null, ip: string | null): Promise<boolean>;
}

/** `NdaEnvelopePort` (23 §8): Documenso mutual-NDA envelopes for `nda_request` diligence items. */
export interface NdaEnvelopePort {
  send(input: { readonly requestRef: string; readonly email: string; readonly name: string }): Promise<{ readonly envelopeRef: string } | null>;
}

/** Keyed hashing for session, email and consent-text hashes (00 §8.4): never a bare SHA-256 of an address. */
export interface ContentHasher {
  hash(kind: 'email' | 'session' | 'text', value: string): Promise<string>;
}

export interface ContentPorts {
  readonly source: ContentSourcePort | null;
  readonly cache: CacheRevalidator | null;
  readonly botCheck: BotCheck | null;
  readonly nda: NdaEnvelopePort | null;
  readonly hasher: ContentHasher | null;
}
