/**
 * Module 11's runtime (profile flows/runtime.ts) from configuration. Every port fails closed when its configuration is
 * missing: no Workers AI token → CVs are not parsed (manual entry stays available); no Didit key or workflow → E-06
 * shows "not available yet"; no KEK or pepper → credential numbers cannot be stored; no storage admin key → uploads
 * are unavailable. Secrets come from the environment (ADR-0031), never the repository.
 *
 * Variables (names decided in build, reported for Doppler): CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_WORKERS_AI_TOKEN,
 * DIDIT_API_KEY, DIDIT_WORKFLOW_ID, DIDIT_DOCUMENT_ONLY_WORKFLOW_ID, DIDIT_WEBHOOK_SECRET, KEK_PII_V<n>,
 * PROFILE_CREDENTIAL_NUMBER_PEPPER, the storage admin key (storage-admin-port.ts), APP_ORIGIN, PROFILE_FAKE_PROVIDERS (local only).
 */
import 'server-only';
import {
  DiditIdentityVerifier,
  FakeCvParser,
  FakeIdentityVerifier,
  MemoryFileStore,
  WebCryptoSecretBox,
  WorkersAiCvParser,
  type CredentialRegistry,
  type ProfileRuntime,
  type SecretBox,
} from '@pantheons/profile';
import { systemClock } from '@pantheons/adapters';
import { runCommand, runQuery } from './composition';
import { getServerEnv } from './env';
import { storageAdminPort } from './storage-admin-port';

const env = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim().length > 0 ? v : undefined;
};

function secretBox(): SecretBox | null {
  const pepper = env('PROFILE_CREDENTIAL_NUMBER_PEPPER');
  const keks = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^KEK_PII_V\d+$/.test(k)));
  if (!pepper || Object.keys(keks).length === 0) return null;
  try {
    return new WebCryptoSecretBox(keks, pepper);
  } catch {
    return null;
  }
}

let runtime: ProfileRuntime | undefined;
const localMemoryStore = new MemoryFileStore();

export function profileRuntime(): ProfileRuntime {
  if (runtime) return runtime;
  const server = getServerEnv();
  const fakes = server.ENVIRONMENT === 'local' && env('PROFILE_FAKE_PROVIDERS') === '1';
  const account = env('CLOUDFLARE_ACCOUNT_ID');
  const aiToken = env('CLOUDFLARE_WORKERS_AI_TOKEN');
  const registries = new Map<string, CredentialRegistry>();
  runtime = {
    clock: systemClock,
    cvParser: fakes ? new FakeCvParser({ ok: false, failure: 'provider_error' }) : account && aiToken ? new WorkersAiCvParser({ accountId: account, apiToken: aiToken }) : null,
    identity: fakes
      ? new FakeIdentityVerifier()
      : new DiditIdentityVerifier({
          apiKey: env('DIDIT_API_KEY') ?? null,
          workflowId: env('DIDIT_WORKFLOW_ID') ?? null,
          documentOnlyWorkflowId: env('DIDIT_DOCUMENT_ONLY_WORKFLOW_ID') ?? null,
          webhookSecret: env('DIDIT_WEBHOOK_SECRET') ?? null,
        }),
    registries,
    files: fakes ? localMemoryStore : storageAdminPort(),
    secrets: secretBox(),
    appOrigin: env('APP_ORIGIN') ?? 'https://app.pantheonsai.com',
    command: runCommand,
    query: runQuery,
  };
  return runtime;
}
