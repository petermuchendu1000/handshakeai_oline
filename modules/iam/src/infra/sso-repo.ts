/** SQL for per-tenant SSO connections and their domains (10 §2.2, §3.6; L-21). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface SsoConnectionRow {
  readonly ssoConnectionId: string;
  readonly labOrgId: string;
  readonly protocol: 'saml' | 'oidc';
  readonly providerRef: string | null;
  readonly idpDisplayName: string;
  readonly status: 'draft' | 'verifying' | 'active' | 'disabled';
  readonly isEnforced: boolean;
  readonly jitRoleId: string | null;
  readonly lastAdminSsoSignInAt: string | null;
  readonly lockVersion: number;
}

interface SsoDbRow {
  id: string;
  lab_org_id: string;
  protocol: 'saml' | 'oidc';
  provider_ref: string | null;
  idp_display_name: string;
  status: SsoConnectionRow['status'];
  is_enforced: boolean;
  jit_role_id: string | null;
  last_admin_sso_sign_in_at: Date | null;
  lock_version: number;
}

const toConnection = (r: SsoDbRow): SsoConnectionRow => ({
  ssoConnectionId: r.id,
  labOrgId: r.lab_org_id,
  protocol: r.protocol,
  providerRef: r.provider_ref,
  idpDisplayName: r.idp_display_name,
  status: r.status,
  isEnforced: r.is_enforced,
  jitRoleId: r.jit_role_id,
  lastAdminSsoSignInAt: r.last_admin_sso_sign_in_at === null ? null : r.last_admin_sso_sign_in_at.toISOString(),
  lockVersion: r.lock_version,
});

export async function findSsoConnection(tx: DbTransaction, ssoConnectionId: string): Promise<SsoConnectionRow | null> {
  const rows = await sqlOf(tx)<SsoDbRow[]>`
    select id, lab_org_id, protocol, provider_ref, idp_display_name, status, is_enforced, jit_role_id,
           last_admin_sso_sign_in_at, lock_version
      from iam.sso_connections where id = ${ssoConnectionId}`;
  const r = rows[0];
  return r === undefined ? null : toConnection(r);
}

export async function insertSsoConnection(
  writer: DbTransaction,
  input: { readonly labOrgId: string; readonly protocol: 'saml' | 'oidc'; readonly idpDisplayName: string; readonly jitRoleId: string | null },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.sso_connections (lab_org_id, protocol, idp_display_name, status, jit_role_id)
    values (${input.labOrgId}, ${input.protocol}, ${input.idpDisplayName}, 'draft', ${input.jitRoleId})
    returning id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam.ConfigureSso: connection row not inserted');
  return id;
}

/** A domain belongs to one tenant only (`IAM.DOMAIN_CLAIMED`): the unique index decides, not a read-then-write. */
export async function addSsoDomain(
  writer: DbTransaction,
  input: { readonly labOrgId: string; readonly ssoConnectionId: string; readonly domain: string; readonly verificationToken: string },
): Promise<'added' | 'claimed'> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.sso_connection_domains (lab_org_id, sso_connection_id, domain, verification_token)
    values (${input.labOrgId}, ${input.ssoConnectionId}, ${input.domain}, ${input.verificationToken})
    on conflict (domain) do nothing
    returning id`;
  return rows.length === 1 ? 'added' : 'claimed';
}

export interface SsoDomainRow {
  readonly ssoConnectionDomainId: string;
  readonly ssoConnectionId: string;
  readonly labOrgId: string;
  readonly domain: string;
  readonly verificationToken: string;
  readonly verifiedAt: string | null;
}

export async function findSsoDomain(tx: DbTransaction, domainId: string): Promise<SsoDomainRow | null> {
  const rows = await sqlOf(tx)<{ id: string; sso_connection_id: string; lab_org_id: string; domain: string; verification_token: string; verified_at: Date | null }[]>`
    select id, sso_connection_id, lab_org_id, domain, verification_token, verified_at
      from iam.sso_connection_domains where id = ${domainId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    ssoConnectionDomainId: r.id,
    ssoConnectionId: r.sso_connection_id,
    labOrgId: r.lab_org_id,
    domain: r.domain,
    verificationToken: r.verification_token,
    verifiedAt: r.verified_at === null ? null : r.verified_at.toISOString(),
  };
}

export async function markSsoDomainVerified(writer: DbTransaction, domainId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.sso_connection_domains set verified_at = now() where id = ${domainId} and verified_at is null returning id`;
  return rows.length === 1;
}

export async function countUnverifiedDomains(tx: DbTransaction, ssoConnectionId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`
    select count(*)::int as n from iam.sso_connection_domains
     where sso_connection_id = ${ssoConnectionId} and verified_at is null`;
  return rows[0]?.n ?? 0;
}

export async function setSsoConnectionStatus(
  writer: DbTransaction,
  ssoConnectionId: string,
  input: { readonly status?: 'draft' | 'verifying' | 'active' | 'disabled'; readonly providerRef?: string | null; readonly isEnforced?: boolean; readonly lastErrorCode?: string | null },
): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    update iam.sso_connections
       set status = coalesce(${input.status ?? null}::text, status),
           provider_ref = case when ${input.providerRef !== undefined} then ${input.providerRef ?? null}::text else provider_ref end,
           is_enforced = coalesce(${input.isEnforced ?? null}::boolean, is_enforced),
           last_error_code = case when ${input.lastErrorCode !== undefined} then ${input.lastErrorCode ?? null}::text else last_error_code end
     where id = ${ssoConnectionId}
    returning id`;
  return rows.length === 1;
}

/** The S-01 discovery read: does this email domain belong to a tenant that enforces SSO? (10 §4.1 step 2.) */
export async function findEnforcedSsoForDomain(tx: DbTransaction, domain: string): Promise<{ labOrgId: string; idpDisplayName: string; ssoConnectionId: string } | null> {
  const rows = await sqlOf(tx)<{ lab_org_id: string; idp_display_name: string; id: string }[]>`
    select c.lab_org_id, c.idp_display_name, c.id
      from iam.sso_connection_domains d
      join iam.sso_connections c on c.id = d.sso_connection_id
     where d.domain = ${domain} and d.verified_at is not null and c.status = 'active' and c.is_enforced
     limit 1`;
  const r = rows[0];
  return r === undefined ? null : { labOrgId: r.lab_org_id, idpDisplayName: r.idp_display_name, ssoConnectionId: r.id };
}

/** Lab sessions of a tenant that did not come through the IdP; guests keep email-link sign-in (10 §3.6). */
export async function revokeNonSsoLabSessions(writer: DbTransaction, labOrgId: string): Promise<string[]> {
  const rows = await sqlOf(writer)<{ session_id: string }[]>`
    update iam.session_contexts sc
       set revoked_at = now(), revoked_reason = 'security_admin'
     where sc.lab_org_id = ${labOrgId}
       and sc.revoked_at is null
       and sc.auth_method not in ('sso_saml', 'sso_oidc')
       and exists (select 1 from iam.lab_memberships m
                    join iam.roles r on r.id = m.role_id
                   where m.user_id = sc.user_id and m.lab_org_id = ${labOrgId}
                     and m.status = 'active' and r.code <> 'lab_guest')
    returning sc.session_id`;
  return rows.map((r) => r.session_id);
}

/** Domains still waiting for their DNS record (job `iam.verify_sso_domains`, 10 §7; stops after 72 hours). */
export async function findDomainsAwaitingVerification(tx: DbTransaction, limit: number, maxHours: number): Promise<SsoDomainRow[]> {
  const rows = await sqlOf(tx)<{ id: string; sso_connection_id: string; lab_org_id: string; domain: string; verification_token: string; verified_at: Date | null }[]>`
    select d.id, d.sso_connection_id, d.lab_org_id, d.domain, d.verification_token, d.verified_at
      from iam.sso_connection_domains d
      join iam.sso_connections c on c.id = d.sso_connection_id
     where d.verified_at is null and c.status = 'verifying'
       and d.created_at > now() - make_interval(hours => ${maxHours})
     order by d.created_at limit ${limit}`;
  return rows.map((r) => ({
    ssoConnectionDomainId: r.id,
    ssoConnectionId: r.sso_connection_id,
    labOrgId: r.lab_org_id,
    domain: r.domain,
    verificationToken: r.verification_token,
    verifiedAt: null,
  }));
}
