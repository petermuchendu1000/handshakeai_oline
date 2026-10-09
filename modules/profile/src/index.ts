/**
 * @pantheons/profile: module 11. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/profile, never this package.
 *
 * What the composition root wires:
 *   commands, queries   every definition, run through executeCommand / the QueryRegistry
 *   subscribers         subscribe(...) registrations for platform.deliver_event
 *   jobs                schedules and the command each job runs; providerJobs are the flows of provider-calling jobs
 *   flows               application services the Server Actions and route handlers call
 *   adapters            the provider ports implemented in infra/ (Workers AI, Didit, Supabase Storage, WebCrypto)
 */
import 'server-only';
export { manifest } from './manifest';
export * from './registry';

export type { ProfileRuntime } from './flows/runtime';
export * from './flows/profile-flows';

export { WorkersAiCvParser, WORKERS_AI_CV_MODEL, CV_PROMPT_VERSION } from './infra/workers-ai-cv-parser';
export { DiditIdentityVerifier, type DiditConfig } from './infra/didit';
export { SupabaseStorageAdminPort } from './infra/storage-admin-port';
export { WebCryptoSecretBox, sha256Hex } from './infra/secret-box';
export { FakeCvParser, FakeIdentityVerifier, FakeRegistry, FakeSecretBox, MemoryFileStore } from './infra/fake-adapters';
export type { CredentialRegistry, CvParser, FileStore, IdentityVerifier, SecretBox } from './domain/ports';

export { PROFILE_ERRORS } from './domain/errors';
export { HOURS_BANDS, ENGAGEMENT_TYPES, PAUSE_REASONS, WEEKDAYS, WINDOW_PARTS, maskFromWindows, windowsFromMask, windowBit } from './domain/availability';
export { REQUIRED_DECLARATIONS } from './domain/work-authorisation';
export { CONSENT_SECTIONS } from './domain/background-check';
export { CV_MIME_TYPES } from './domain/cv';
export { practitionerStatusLabel, ATTENTION_CODES } from './domain/credentials';
export { IDV_FAILURE_CODES, REQUESTED_CHECK_CODES } from './domain/identity';
