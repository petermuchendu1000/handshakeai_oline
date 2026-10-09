/**
 * Ports used only by module 11 (37 §8): implemented in `infra/` and supplied by the composition root's
 * `profile-runtime.ts`; tests supply the fakes in `infra/fake-adapters.ts`. No port ever returns an identity-document
 * image, a selfie or a link to one (C15, PRF-3).
 */
import type { CvFailureCode, CvMimeType } from './cv';
import type { CredentialMatchV1 } from './credentials';
import type { NormalisedIdvResult } from './identity';

/** CV parsing (11 §8, ADR-0012). */
export interface CvParser {
  /** `parser_version`: adapter, model and prompt version, e.g. `cloudflare-workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast:cv-v1`. */
  readonly version: string;
  /**
   * C15: the provider's terms forbid training on our inputs. The parse job refuses an adapter without it
   * (`profile.c15_cv_parse_adapter_requires_no_training_terms`).
   */
  readonly noTrainingTerms: boolean;
  parse(file: { readonly bytes: Uint8Array; readonly mimeType: CvMimeType; readonly fileName: string }): Promise<{ ok: true; payload: unknown } | { ok: false; failure: CvFailureCode }>;
}

export type IdvFlow = 'standard' | 'document_only' | 'assisted';

export interface IdvWebhook {
  readonly sessionRef: string;
  readonly eventId: string | null;
  readonly result: NormalisedIdvResult;
}

/** Identity verification behind a vendor-neutral port (ADR-0005 as amended by ADR-0025). */
export interface IdentityVerifier {
  readonly provider: 'didit' | 'persona' | 'stripe_identity';
  /** Whether the vendor account has a workflow for the flow (a document-only flow for manual reviews, R-091). */
  supports(flow: IdvFlow): boolean;
  startSession(input: { readonly practitionerRef: string; readonly callbackUrl: string; readonly flow: IdvFlow; readonly language: string }): Promise<{ ok: true; sessionRef: string; hostedUrl: string } | { ok: false; failure: 'unavailable' | 'not_configured' }>;
  getResult(sessionRef: string): Promise<{ ok: true; result: NormalisedIdvResult } | { ok: false; failure: 'unavailable' | 'not_found' | 'not_configured' }>;
  /** Verifies the signature over the raw body before parsing; returns only the allowlisted envelope (R-092). */
  verifyWebhook(rawBody: string, headers: { get(name: string): string | null }, nowSeconds: number): Promise<{ ok: true; webhook: IdvWebhook | null } | { ok: false; failure: 'signature' | 'stale' | 'malformed' | 'not_configured' }>;
  /** C15: deletes the vendor's copy of the session; `erasure` purges any retained biometric template too. */
  deleteSubjectData(sessionRef: string, options: { readonly erasure: boolean; readonly instructionId: string }): Promise<{ ok: true } | { ok: false; failure: 'unavailable' | 'not_configured' }>;
}

export interface RegistryClaim {
  readonly credentialTypeCode: string;
  readonly jurisdictionCode: string | null;
  readonly number: string | null;
  readonly name: string | null;
}

/** One adapter per API-backed registry (11 §8); none is contracted at MVP (D-42), so the catalogue starts empty. */
export interface CredentialRegistry {
  readonly adapterKey: string;
  lookup(claim: RegistryClaim): Promise<
    | { ok: true; match: CredentialMatchV1; registryCheckedAt: string | null; snapshot: { bytes: Uint8Array; contentType: string } }
    | { ok: false; failure: 'unavailable' | 'timeout' }
  >;
  health(): Promise<{ ok: boolean; latencyMs: number }>;
}

/** Background check provider (v1; chosen by ADR, 02 row 34). */
export interface BackgroundCheckProvider {
  readonly provider: string;
  startCheck(input: { readonly backgroundCheckRef: string; readonly callbackUrl: string }): Promise<{ ok: true; providerRef: string; hostedUrl: string } | { ok: false; failure: 'unavailable' | 'not_configured' }>;
}

/** Private object storage for profile-owned files (buckets `cv-documents`, `evidence`). */
export interface FileStore {
  put(bucket: string, path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(bucket: string, path: string): Promise<Uint8Array | null>;
  remove(bucket: string, path: string): Promise<void>;
}

/** Envelope encryption of credential numbers and the keyed duplicate hash (00 §14, ADR-0017). */
export interface SecretBox {
  encrypt(plaintext: string): Promise<Uint8Array>;
  decrypt(ciphertext: Uint8Array): Promise<string>;
  hmac(text: string): Promise<string>;
}
