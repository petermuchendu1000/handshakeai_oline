/** SQL for lab API keys (10 §2.2, §3.10, §4.6; L-17). The secret is only ever stored as a keyed hash. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

/**
 * A key as every caller but the authentication path sees it: **without** `secret_sha256`.
 *
 * `authenticated` is granted `select` on `iam.api_keys` column by column and `secret_sha256` is deliberately
 * left out (`20261010100200_iam_api_keys_and_sso.sql:142`; 30 §4.4 item 4). A read that names the column
 * therefore raises `42501` for any lab member, so the secret is kept out of the shared row type rather than
 * left to each call site to remember.
 */
export interface ApiKeyRow {
  readonly apiKeyId: string;
  readonly labOrgId: string;
  readonly name: string;
  readonly keyPrefix: string;
  readonly scopes: readonly string[];
  readonly projectScope: 'all' | 'selected';
  readonly ipAllowlist: readonly string[];
  readonly expiresAt: string;
  readonly status: 'active' | 'revoked' | 'expired';
  readonly createdByUserId: string;
  readonly rotatedFromId: string | null;
  readonly lastUsedAt: string | null;
}

/** The authentication path's row: readable only as `writer_iam`, which is why it is a separate type. */
export interface ApiKeySecretRow extends ApiKeyRow {
  readonly secretSha256: string;
}

interface ApiKeyDbRow {
  id: string;
  lab_org_id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  project_scope: 'all' | 'selected';
  ip_allowlist: string[] | null;
  expires_at: Date;
  status: ApiKeyRow['status'];
  created_by_user_id: string;
  rotated_from_id: string | null;
  last_used_at: Date | null;
}

const toKey = (r: ApiKeyDbRow): ApiKeyRow => ({
  apiKeyId: r.id,
  labOrgId: r.lab_org_id,
  name: r.name,
  keyPrefix: r.key_prefix,
  scopes: r.scopes,
  projectScope: r.project_scope,
  ipAllowlist: r.ip_allowlist ?? [],
  expiresAt: r.expires_at.toISOString(),
  status: r.status,
  createdByUserId: r.created_by_user_id,
  rotatedFromId: r.rotated_from_id,
  lastUsedAt: r.last_used_at === null ? null : r.last_used_at.toISOString(),
});


export async function insertApiKey(
  writer: DbTransaction,
  input: {
    readonly labOrgId: string;
    readonly name: string;
    readonly keyPrefix: string;
    readonly secretSha256: string;
    readonly scopes: readonly string[];
    readonly projectScope: 'all' | 'selected';
    readonly ipAllowlist: readonly string[];
    readonly expiresAt: string;
    readonly createdByUserId: string;
    readonly rotatedFromId: string | null;
  },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, project_scope, ip_allowlist,
                              expires_at, status, created_by_user_id, rotated_from_id, created_by)
    values (${input.labOrgId}, ${input.name}, ${input.keyPrefix}, ${input.secretSha256}, ${[...input.scopes]}::text[],
            ${input.projectScope},
            case when cardinality(${[...input.ipAllowlist]}::text[]) = 0 then null
                 else ${[...input.ipAllowlist]}::text[]::cidr[] end,
            ${input.expiresAt}::timestamptz, 'active', ${input.createdByUserId}, ${input.rotatedFromId},
            ${input.createdByUserId})
    returning id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam.CreateApiKey: key row not inserted');
  return id;
}

export async function setApiKeyProjects(writer: DbTransaction, labOrgId: string, apiKeyId: string, projectIds: readonly string[]): Promise<void> {
  const sql = sqlOf(writer);
  await sql`delete from iam.api_key_projects where api_key_id = ${apiKeyId}`;
  if (projectIds.length === 0) return;
  await sql`
    insert into iam.api_key_projects (lab_org_id, api_key_id, project_id)
    select ${labOrgId}, ${apiKeyId}, unnest(${[...projectIds]}::uuid[])
    on conflict (api_key_id, project_id) do nothing`;
}

/**
 * One key by id, read **as the actor** by `RotateApiKey` and `RevokeApiKey`. It must not name
 * `secret_sha256`: no caller needs it, and `authenticated` has no privilege on that column, so naming it
 * turned every tenant-side rotate and revoke into `IAM.INTERNAL {"sqlstate":"42501"}` — a leaked key the
 * customer could not revoke from L-17.
 */
export async function findApiKey(tx: DbTransaction, apiKeyId: string): Promise<ApiKeyRow | null> {
  const sql = sqlOf(tx);
  const rows = await sql<ApiKeyDbRow[]>`
    select id, lab_org_id, name, key_prefix, scopes, project_scope,
           (select array_agg(host(c)::text || '/' || masklen(c)) from unnest(ip_allowlist) c) as ip_allowlist,
           expires_at, status, created_by_user_id, rotated_from_id, last_used_at
      from iam.api_keys where id = ${apiKeyId}`;
  const r = rows[0];
  return r === undefined ? null : toKey(r);
}

/**
 * The authentication read: by prefix only. The secret is compared in the domain, in constant time, against
 * the keyed hash — never in SQL, so a timing difference in the database cannot leak it (10 §4.6 item 1).
 */
export async function findApiKeyByPrefix(tx: DbTransaction, keyPrefix: string): Promise<ApiKeySecretRow | null> {
  const rows = await sqlOf(tx)<(ApiKeyDbRow & { secret_sha256: string })[]>`
    select id, lab_org_id, name, key_prefix, secret_sha256, scopes, project_scope,
           (select array_agg(host(c)::text || '/' || masklen(c)) from unnest(ip_allowlist) c) as ip_allowlist,
           expires_at, status, created_by_user_id, rotated_from_id, last_used_at
      from iam.api_keys where key_prefix = ${keyPrefix}`;
  const r = rows[0];
  return r === undefined ? null : { ...toKey(r), secretSha256: r.secret_sha256 };
}

export async function listApiKeyProjects(tx: DbTransaction, apiKeyId: string): Promise<string[]> {
  const rows = await sqlOf(tx)<{ project_id: string }[]>`
    select project_id from iam.api_key_projects where api_key_id = ${apiKeyId} order by project_id`;
  return rows.map((r) => r.project_id);
}

export async function revokeApiKey(
  writer: DbTransaction,
  apiKeyId: string,
  reason: 'user_revoked' | 'rotated' | 'member_removed' | 'security_incident',
  revokedByUserId: string | null,
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.api_keys set status = 'revoked', revoked_at = now(), revoke_reason = ${reason},
                            revoked_by_user_id = ${revokedByUserId}
     where id = ${apiKeyId} and status = 'active'
    returning id`;
  return rows.length === 1;
}

/** Rotation overlap: the old key keeps working for a short, bounded window (L-17, 10 §3.10). */
export async function shortenApiKeyExpiry(writer: DbTransaction, apiKeyId: string, overlapHours: number): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.api_keys
       set expires_at = least(expires_at, now() + make_interval(hours => ${overlapHours}))
     where id = ${apiKeyId} and status = 'active'
    returning id`;
  return rows.length === 1;
}

/** Throttled `last_used_at` (10 §2.2 `iam.api_key_touch_seconds`): keeps writes low on the free database. */
export async function touchApiKey(writer: DbTransaction, apiKeyId: string, region: string | null, touchSeconds: number): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.api_keys
       set last_used_at = now(), last_used_ip_region = ${region}
     where id = ${apiKeyId}
       and (last_used_at is null or last_used_at < now() - make_interval(secs => ${touchSeconds}))
    returning id`;
  return rows.length === 1;
}

export async function expireApiKeys(writer: DbTransaction, limit: number): Promise<{ apiKeyId: string; labOrgId: string }[]> {
  const rows = await sqlOf(writer)<{ id: string; lab_org_id: string }[]>`
    update iam.api_keys set status = 'expired'
     where id in (select id from iam.api_keys where status = 'active' and expires_at <= now() order by expires_at limit ${limit})
    returning id, lab_org_id`;
  return rows.map((r) => ({ apiKeyId: r.id, labOrgId: r.lab_org_id }));
}

export interface ApiKeyView {
  readonly apiKeyId: string;
  readonly name: string;
  readonly keyPrefix: string;
  readonly scopes: readonly string[];
  readonly projectScope: 'all' | 'selected';
  readonly projectIds: readonly string[];
  readonly createdByUserId: string;
  readonly expiresAt: string;
  readonly status: 'active' | 'revoked' | 'expired';
  readonly lastUsedAt: string | null;
  readonly lastUsedIpRegion: string | null;
  readonly rotatedFromId: string | null;
}

/** L-17's table: never the secret, and never a column the request role has no grant on. */
export async function listApiKeys(tx: DbTransaction, labOrgId: string, limit: number): Promise<ApiKeyView[]> {
  const rows = await sqlOf(tx)<
    {
      id: string; name: string; key_prefix: string; scopes: string[]; project_scope: 'all' | 'selected';
      project_ids: string[]; created_by_user_id: string; expires_at: Date; status: ApiKeyView['status'];
      last_used_at: Date | null; last_used_ip_region: string | null; rotated_from_id: string | null;
    }[]
  >`
    select k.id, k.name, k.key_prefix, k.scopes, k.project_scope,
           coalesce((select array_agg(p.project_id order by p.project_id) from iam.api_key_projects p where p.api_key_id = k.id), '{}') as project_ids,
           k.created_by_user_id, k.expires_at, k.status, k.last_used_at, k.last_used_ip_region, k.rotated_from_id
      from iam.api_keys k
     where k.lab_org_id = ${labOrgId}
     order by k.status = 'active' desc, k.expires_at desc
     limit ${limit}`;
  return rows.map((r) => ({
    apiKeyId: r.id,
    name: r.name,
    keyPrefix: r.key_prefix,
    scopes: r.scopes,
    projectScope: r.project_scope,
    projectIds: r.project_ids,
    createdByUserId: r.created_by_user_id,
    expiresAt: r.expires_at.toISOString(),
    status: r.status,
    lastUsedAt: r.last_used_at === null ? null : r.last_used_at.toISOString(),
    lastUsedIpRegion: r.last_used_ip_region,
    rotatedFromId: r.rotated_from_id,
  }));
}
