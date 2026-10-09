/**
 * Ports 19 uses (19 §8). The composition root supplies them through `configureRecord` (infra/runtime.ts); tests
 * supply fakes. Every port fails closed when unconfigured.
 */
import type { ArtifactSigner, PdfRenderer, RandomSource } from '@pantheons/kernel';

/**
 * Envelope encryption of share-link tokens under the `KEK_SECRETS_V<n>` family with AAD
 * `record.share_links.token_ciphertext:<id>` (19 §2.2, 35 R-077, ADR-0017).
 */
export interface TokenCipher {
  encrypt(plaintext: string, aad: string): Promise<Uint8Array>;
  decrypt(ciphertext: Uint8Array, aad: string): Promise<string>;
}

/** Private object storage for Record and letter PDFs (bucket `record-documents`, ADR-0007). */
export interface RecordDocumentStore {
  put(bucket: string, path: string, body: Uint8Array, contentType: string): Promise<void>;
  signedUrl(bucket: string, path: string, ttlSeconds: number, downloadName: string): Promise<string>;
}

export interface RecordPorts {
  readonly signer: ArtifactSigner;
  readonly random: RandomSource;
  readonly tokens: TokenCipher;
  /** 26's PdfRenderer (35 R-152); absent until 26 provides an adapter, and then PDFs fail with a retry state. */
  readonly pdf: PdfRenderer | null;
  readonly documents: RecordDocumentStore | null;
  /** SHA-256 (WebCrypto in production). */
  sha256(data: Uint8Array | string): Promise<Uint8Array>;
}
