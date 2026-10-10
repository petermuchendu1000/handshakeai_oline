/**
 * Ports 20 uses (20 §8.1). The composition root supplies them through `configureLedger` (infra/runtime.ts); tests
 * supply fakes. Every port fails closed when unconfigured: no signature, no artefact, no export.
 */
import type { ArtifactSigner, PdfRenderer } from '@pantheons/kernel';

/** Object storage: public artefacts (R2 `public/ledger/…`) and tenant exports (bucket `ledger-exports`). */
export interface LedgerObjectStore {
  put(bucket: string, path: string, body: Uint8Array, contentType: string): Promise<void>;
  /** A public URL for `public-assets` objects, a short-lived signed URL for the rest. */
  url(bucket: string, path: string, ttlSeconds: number, downloadName: string): Promise<string>;
}

export interface LedgerPorts {
  readonly signer: ArtifactSigner;
  /** 26's PdfRenderer (R-152); null until 26 ships an adapter: the method PDF and L-18 PDF are then not produced. */
  readonly pdf: PdfRenderer | null;
  readonly store: LedgerObjectStore | null;
  sha256(data: Uint8Array | string): Promise<Uint8Array>;
  /** Git SHA of the deploy (`metric_computations.code_release`). */
  readonly release: string;
}
