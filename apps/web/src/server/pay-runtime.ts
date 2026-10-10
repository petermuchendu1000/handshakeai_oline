/**
 * Module 17's runtime (pay flows/runtime.ts) assembled from configuration (37 §5, §8). Every port fails closed when
 * its configuration is missing, never insecure:
 *
 *   - no `PAY_RAILS=live` → the FakeRail everywhere, because no Stripe or Wise credentials exist (02 §3); the
 *     `pay.payouts_enabled` kill switch is off by its declaration, so no money moves either way;
 *   - `PAY_RAILS=live` but no secrets for an account's `secrets_ref` → `rails.forAccount` throws
 *     `RailUnavailableError` rather than build an adapter with an empty key (the attempt becomes `unknown`, 17 §4.5);
 *   - no `FILES_AGE_RECIPIENT_V<n>` → `sealer.seal` rejects, so a W-8BEN is never stored unsealed (ADR-0017, R-078);
 *   - no storage admin key → `store.put` rejects, so a document is never recorded as stored when it is not;
 *   - a provider account that cannot be resolved → `providerAccount` returns null and the webhook route answers 503.
 *
 * Secrets come from the environment (ADR-0031), never the repository.
 *
 * Variables (names decided in this build, reported for Doppler): PAY_RAILS, FILES_AGE_RECIPIENT_V<n>,
 * PAY_STRIPE_PROVIDER_ACCOUNT_ID, PAY_WISE_PROVIDER_ACCOUNT_ID, and per provider account the Doppler names
 * `<SECRETS_REF>_API_KEY`, `_WEBHOOK_SECRET`, `_CONNECTED_ACCOUNT`, `_FINANCIAL_ACCOUNT`, `_API_TOKEN`,
 * `_PROFILE_ID`, `_PUBLIC_KEY_PEM` (`secrets_ref` is a Doppler name, never a secret; 17 §2.2).
 */
import 'server-only';
import { sqlOf, withActor } from '@pantheons/db';
import { systemActor, type ActorContext } from '@pantheons/kernel';
import {
  AgeSealer,
  EcbFxPort,
  makeRailResolver,
  RailUnavailableError,
  type PayObjectStore,
  type PayRuntime,
  type RailResolver,
  type SensitiveObjectSealer,
} from '@pantheons/pay';
import { runCommand, runQuery } from './composition';
import { getDb } from './db';
import { storageAdminPort } from './storage-admin-port';

const env = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim().length > 0 ? v : undefined;
};

// ---- Rails -----------------------------------------------------------------------------------------------------

/** The secret names a rail adapter reads, per `provider_accounts.secrets_ref` (an uppercase Doppler name). */
const SECRET_KEYS = ['api_key', 'webhook_secret', 'connected_account', 'financial_account', 'api_token', 'profile_id', 'public_key_pem'] as const;

/** `<SECRETS_REF>_<KEY>` from the environment; undefined when the account has no secrets configured at all. */
function secretsFor(secretsRef: string): Record<string, string> | undefined {
  if (!/^[A-Z][A-Z0-9_]{2,100}$/.test(secretsRef)) return undefined;
  const found: Record<string, string> = {};
  for (const key of SECRET_KEYS) {
    const value = env(`${secretsRef}_${key.toUpperCase()}`);
    if (value) found[key] = value;
  }
  return Object.keys(found).length > 0 ? found : undefined;
}

function railResolver(): RailResolver {
  if (env('PAY_RAILS') !== 'live') return makeRailResolver({ mode: 'fake' });
  const secrets = { get: secretsFor };
  const live = makeRailResolver({ mode: 'live', secrets });
  return {
    forAccount(account) {
      if (!secretsFor(account.secretsRef)) throw new RailUnavailableError(`PAY.RAIL_NOT_CONFIGURED: no secrets for ${account.secretsRef}`);
      return live.forAccount(account);
    },
  };
}

// ---- Sealing and storage ---------------------------------------------------------------------------------------

/** The highest `FILES_AGE_RECIPIENT_V<n>` present, so a key rotation seals to the new recipient without a deploy. */
function ageRecipient(): { ref: string; publicKey: string } | null {
  const versions = Object.entries(process.env)
    .filter(([k, v]) => /^FILES_AGE_RECIPIENT_V\d+$/.test(k) && typeof v === 'string' && v.trim().length > 0)
    .map(([k, v]) => ({ ref: k, publicKey: (v as string).trim(), n: Number(/\d+$/.exec(k)?.[0] ?? '0') }))
    .sort((a, b) => b.n - a.n);
  const best = versions[0];
  return best ? { ref: best.ref, publicKey: best.publicKey } : null;
}

function sealer(): SensitiveObjectSealer {
  const recipient = ageRecipient();
  if (!recipient) return { recipientRef: 'unconfigured', seal: async () => Promise.reject(new Error('PAY.SEALER_NOT_CONFIGURED')) };
  return new AgeSealer(recipient.ref, recipient.publicKey);
}

function objectStore(): PayObjectStore {
  const files = storageAdminPort();
  if (!files) return { put: async () => Promise.reject(new Error('PAY.OBJECT_STORE_NOT_CONFIGURED')) };
  return { put: (bucket, path, body, contentType) => files.put(bucket, path, body, contentType) };
}

// ---- platform.register_upload → store.put → platform.finalise_upload -------------------------------------------

async function sha256Hex(body: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', body as unknown as ArrayBufferView<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 10 MiB, the same ceiling 26 uses for rendered practitioner documents (record/infra/platform.ts). */
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

type UploadInput = Parameters<PayRuntime['uploadSealed']>[0];

/**
 * Registers the file as `writer_pay`, writes the bytes to the path 26 built (paths are never passed in, 26 §4.3
 * step 1), then finalises it with the size and digest. A storage failure leaves the row `pending_upload`, which
 * `platform.ExpireAbandonedUploads` clears: no row ever claims bytes that are not there.
 */
async function uploadSealed(input: UploadInput): Promise<{ fileId: string; sha256: string }> {
  const store = objectStore();
  const digest = await sha256Hex(input.body);
  const actor = systemActor('pay.store_document', crypto.randomUUID());
  const classification = input.bucket === 'tax-forms' ? 'pii_sensitive' : 'pii_direct';
  const registered = await withActor(getDb(), actor, (tx) =>
    tx.asWriter('pay', async (w) => {
      const rows = await sqlOf(w)<{ file_id: string; object_path: string }[]>`select file_id, object_path from platform.register_upload(
          p_bucket => ${input.bucket}, p_path_scope => 'practitioner', p_owner_module => 'pay', p_owner_type => ${input.ownerType},
          p_owner_id => ${input.ownerId}, p_classification => ${classification}, p_declared_mime_type => ${input.mimeType},
          p_declared_size_bytes => ${input.body.byteLength}, p_max_size_bytes => ${MAX_DOCUMENT_BYTES},
          p_practitioner_id => ${input.practitionerId}, p_extension => ${input.extension})`;
      const row = rows[0];
      if (!row) throw new Error('PAY.UPLOAD_NOT_REGISTERED');
      return { fileId: row.file_id, objectPath: row.object_path };
    }),
  );
  await store.put(input.bucket, registered.objectPath, input.body, input.contentType);
  await withActor(getDb(), actor, (tx) =>
    tx.asWriter('pay', async (w) => {
      await sqlOf(w)`select platform.finalise_upload(${registered.fileId}, ${input.body.byteLength}, ${digest}, ${input.mimeType})`;
    }),
  );
  return { fileId: registered.fileId, sha256: digest };
}

// ---- Provider accounts -----------------------------------------------------------------------------------------

interface ProviderAccountRow {
  id: string;
  provider: 'stripe' | 'wise';
  product: 'connect' | 'global_payouts' | 'wise_business';
  external_account_ref: string;
  currency: string;
  mode: 'test' | 'live';
  secrets_ref: string;
}

const lookupActor = (): ActorContext => systemActor('pay.poll_payouts', crypto.randomUUID());

/** One active provider account by id; null when it does not exist or is not active (the caller fails closed). */
async function providerAccount(id: string): Promise<PayRuntimeAccount | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return withActor(getDb(), lookupActor(), async (tx) => {
    const rows = await sqlOf(tx)<ProviderAccountRow[]>`select id, provider, product, external_account_ref, currency, mode, secrets_ref
        from pay.provider_accounts where id = ${id}::uuid and status = 'active'`;
    const row = rows[0];
    return row ? toAccount(row) : null;
  });
}

type PayRuntimeAccount = Awaited<ReturnType<PayRuntime['providerAccount']>> & object;

function toAccount(row: ProviderAccountRow): PayRuntimeAccount {
  return {
    id: row.id,
    provider: row.provider,
    product: row.product,
    externalAccountRef: row.external_account_ref,
    currency: row.currency,
    mode: row.mode,
    secretsRef: row.secrets_ref,
  };
}

/**
 * The provider account a webhook delivery belongs to (17 §4.5 item 5), for the routes. Resolution order, all of it
 * fail-closed — nothing is guessed and nothing from the body is trusted beyond matching an account we already hold:
 *
 *   1. the account id the route was given (`?account=`, or `PAY_{STRIPE,WISE}_PROVIDER_ACCOUNT_ID`);
 *   2. the provider's own account reference found in the raw payload, matched against `external_account_ref`;
 *   3. the single active account for that provider, when there is exactly one.
 *
 * Null when none of those identify one account: the route then answers 503 and stores nothing.
 */
export async function resolveProviderAccountId(provider: 'stripe' | 'wise', hint: string | null, externalRefs: readonly string[]): Promise<string | null> {
  if (hint) {
    const byId = await providerAccount(hint);
    if (byId && byId.provider === provider) return byId.id;
    return null;
  }
  return withActor(getDb(), lookupActor(), async (tx) => {
    const rows = await sqlOf(tx)<Pick<ProviderAccountRow, 'id' | 'external_account_ref'>[]>`select id, external_account_ref
        from pay.provider_accounts where provider = ${provider} and status = 'active'`;
    if (externalRefs.length > 0) {
      const matched = rows.filter((r) => externalRefs.includes(r.external_account_ref));
      if (matched.length === 1) return matched[0]!.id;
      if (matched.length > 1) return null;
    }
    return rows.length === 1 ? rows[0]!.id : null;
  });
}

// ---- The runtime -----------------------------------------------------------------------------------------------

let runtime: PayRuntime | undefined;

export function payRuntime(): PayRuntime {
  if (runtime) return runtime;
  runtime = {
    rails: railResolver(),
    fx: new EcbFxPort(),
    sealer: sealer(),
    store: objectStore(),
    command: runCommand,
    query: runQuery,
    uploadSealed,
    providerAccount,
  };
  return runtime;
}
