/**
 * Delivery's runtime ports, configured once by the composition root (`apps/web/src/server/delivery-runtime.ts`):
 * object storage for batch files and signed URLs (26 `StorageAdminPort`), the Ed25519 `ArtifactSigner` over the
 * canonical manifest (26, ADR-0018), the tagged-PDF renderer, and the age encryptor for `lab_key` batches. A port
 * that is not wired fails the command closed with `DELIVERY.PORT_UNWIRED` — it is never stubbed with a fake result.
 */
import type { ArtifactSigner, ObjectStore, PdfRenderer } from '@pantheons/kernel';

/** Streaming age (X25519) encryption for Restricted `lab_key` batches (21 §4.3 step 5). */
export interface AgeEncryptor {
  /** Encrypt `plaintext` to the given age recipients; the file key is discarded after use. */
  encrypt(recipients: readonly string[], plaintext: Uint8Array): Promise<Uint8Array>;
  /** The age recipient fingerprint (for `recipient_fingerprints`), or null if the key does not parse. */
  fingerprint(recipient: string): string | null;
}

export interface DeliveryPorts {
  readonly objectStore: ObjectStore | null;
  readonly signer: ArtifactSigner | null;
  readonly pdf: PdfRenderer | null;
  readonly age: AgeEncryptor | null;
  /** The bucket that holds delivered batch objects (download tier). */
  readonly bucket: string;
  /** v1 features gated off at MVP (bucket push, API destinations, Parquet). */
  readonly bucketDestinationsEnabled: boolean;
  readonly parquetEnabled: boolean;
}

const unwired: DeliveryPorts = { objectStore: null, signer: null, pdf: null, age: null, bucket: 'deliveries', bucketDestinationsEnabled: false, parquetEnabled: false };

let ports: DeliveryPorts = unwired;

export function configureDeliveryPorts(next: Partial<DeliveryPorts>): void {
  ports = { ...ports, ...next };
}

export function deliveryPorts(): DeliveryPorts {
  return ports;
}
