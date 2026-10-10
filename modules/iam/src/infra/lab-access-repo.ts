/** SQL for per-tenant sign-in policy (10 §2.2 `lab_access_policies`; L-20, L-21). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

/**
 * The tenant's default policy, created once. Google sign-in is **off** by default for labs (`35` R-084,
 * Q-10-15) and email links are on, so a new tenant can always reach its portal while SSO is being set up.
 */
export async function ensureLabAccessPolicy(writer: DbTransaction, labOrgId: string): Promise<boolean> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.lab_access_policies (lab_org_id, allow_email_link, allow_google, mfa_required_all)
    values (${labOrgId}, true, false, false)
    on conflict (lab_org_id) do nothing
    returning id`;
  return rows.length === 1;
}

export interface LabAccessPolicyRow {
  readonly labOrgId: string;
  readonly allowEmailLink: boolean;
  readonly allowGoogle: boolean;
  readonly mfaRequiredAll: boolean;
  readonly sessionMaxHours: number | null;
  readonly guestMaxDays: number | null;
}

export async function findLabAccessPolicy(tx: DbTransaction, labOrgId: string): Promise<LabAccessPolicyRow | null> {
  const rows = await sqlOf(tx)<
    { lab_org_id: string; allow_email_link: boolean; allow_google: boolean; mfa_required_all: boolean; session_max_hours: number | null; guest_max_days: number | null }[]
  >`
    select lab_org_id, allow_email_link, allow_google, mfa_required_all, session_max_hours, guest_max_days
      from iam.lab_access_policies where lab_org_id = ${labOrgId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    labOrgId: r.lab_org_id,
    allowEmailLink: r.allow_email_link,
    allowGoogle: r.allow_google,
    mfaRequiredAll: r.mfa_required_all,
    sessionMaxHours: r.session_max_hours,
    guestMaxDays: r.guest_max_days,
  };
}

/** The SSO connections and their domains for L-21's card and for S-01's enforced-domain discovery. */
export interface SsoConnectionRow {
  readonly ssoConnectionId: string;
  readonly protocol: 'saml' | 'oidc';
  readonly idpDisplayName: string;
  readonly status: 'draft' | 'verifying' | 'active' | 'disabled';
  readonly isEnforced: boolean;
  readonly lastErrorCode: string | null;
  readonly domains: readonly { readonly domain: string; readonly verifiedAt: string | null }[];
}

export async function listSsoConnections(tx: DbTransaction, labOrgId: string): Promise<SsoConnectionRow[]> {
  const sql = sqlOf(tx);
  const rows = await sql<
    { id: string; protocol: 'saml' | 'oidc'; idp_display_name: string; status: SsoConnectionRow['status']; is_enforced: boolean; last_error_code: string | null }[]
  >`
    select id, protocol, idp_display_name, status, is_enforced, last_error_code
      from iam.sso_connections where lab_org_id = ${labOrgId} order by created_at`;
  if (rows.length === 0) return [];
  const domains = await sql<{ sso_connection_id: string; domain: string; verified_at: Date | null }[]>`
    select sso_connection_id, domain, verified_at from iam.sso_connection_domains
     where lab_org_id = ${labOrgId} order by domain`;
  return rows.map((r) => ({
    ssoConnectionId: r.id,
    protocol: r.protocol,
    idpDisplayName: r.idp_display_name,
    status: r.status,
    isEnforced: r.is_enforced,
    lastErrorCode: r.last_error_code,
    domains: domains
      .filter((d) => d.sso_connection_id === r.id)
      .map((d) => ({ domain: d.domain, verifiedAt: d.verified_at === null ? null : d.verified_at.toISOString() })),
  }));
}

/** The roles × permissions matrix L-21 and A-29 render (10 §2.2, §5.2 `GetRolesMatrix`). Reference data. */
export async function listRolePermissions(tx: DbTransaction, actorKind: 'lab_member' | 'staff'): Promise<{ roleCode: string; roleName: string; description: string; requiresMfa: boolean; isTwoPersonGrant: boolean; permissions: string[] }[]> {
  const rows = await sqlOf(tx)<
    { code: string; name: string; description: string; requires_mfa: boolean; is_two_person_grant: boolean; permissions: string[] }[]
  >`
    select r.code, r.name, r.description, r.requires_mfa, r.is_two_person_grant,
           coalesce((select array_agg(p.code order by p.code)
                       from iam.role_permissions rp join iam.permissions p on p.id = rp.permission_id
                      where rp.role_id = r.id), '{}') as permissions
      from iam.roles r
     where r.actor_kind = ${actorKind} and r.status = 'active'
     order by r.code`;
  return rows.map((r) => ({
    roleCode: r.code,
    roleName: r.name,
    description: r.description,
    requiresMfa: r.requires_mfa,
    isTwoPersonGrant: r.is_two_person_grant,
    permissions: r.permissions,
  }));
}
