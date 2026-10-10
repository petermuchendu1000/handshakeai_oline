/**
 * The L-17 and L-21 read models (10 §5.2, §9). Visibility is RLS: `api_keys:configure` for the key table,
 * `org:configure` or `security:read` for the policy and SSO cards, and the staff-access slice through the
 * grants a lab is entitled to see (D-82).
 */
import { defineQuery, fail, isStaff, isSystem, ok } from '@pantheons/kernel';
import { GetLabAccessSettings, ListApiKeys, ListStaffWithTenantAccess, ListTenantsWithoutAdmin } from '@pantheons/contracts/iam';
import { sqlOf } from '@pantheons/db';
import { API_KEY_SCOPES, apiKeyState, verificationRecord } from '../domain/lab-access';
import { IAM_ERRORS } from '../domain/errors';
import { listApiKeys } from '../infra/api-keys-repo';
import { findLabAccessPolicy, listSsoConnections } from '../infra/lab-access-repo';
import { readNumber } from '../infra/parameters';

const inTenant = (actor: { kind: string }): boolean => actor.kind === 'lab_member';

/** iam.ListApiKeys (L-17): keys without secrets, with the state the clock gives them and the expiry notice. */
export const listApiKeysQuery = defineQuery(ListApiKeys, {
  authorize: (actor) => inTenant(actor) || isStaff(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const [maxDays, flags] = await Promise.all([readNumber(ctx, 'iam.api_key_max_days'), ctx.flags.evaluate(['iam.lab_api'] as const)]);
    if (!maxDays.ok) return maxDays;
    // L-17 shows the banner fourteen days before a key stops working (10 §4.6 item 3).
    const expiryNoticeDays = 14;
    const rows = await listApiKeys(ctx.tx, input.labOrgId, input.limit);
    const now = Date.parse(ctx.now);
    return ok({
      keys: rows.map((k) => {
        const state = apiKeyState({ status: k.status, expiresAt: k.expiresAt, now: ctx.now });
        return {
          apiKeyId: k.apiKeyId,
          name: k.name,
          keyPrefix: k.keyPrefix,
          scopes: [...k.scopes],
          projectScope: k.projectScope,
          projectIds: [...k.projectIds],
          createdByUserId: k.createdByUserId,
          expiresAt: k.expiresAt,
          status: k.status,
          state,
          expiringSoon: state === 'active' && Date.parse(k.expiresAt) - now <= expiryNoticeDays * 86_400_000,
          lastUsedAt: k.lastUsedAt,
          lastUsedIpRegion: k.lastUsedIpRegion,
          rotatedFromId: k.rotatedFromId,
        };
      }),
      apiAvailable: flags['iam.lab_api'] === true,
      expiryNoticeDays,
      maxExpiryDays: maxDays.value,
      scopes: [...API_KEY_SCOPES],
    });
  },
});

/** iam.GetLabAccessSettings (L-21, L-20): the sign-in policy and the SSO connections with their DNS records. */
export const getLabAccessSettings = defineQuery(GetLabAccessSettings, {
  authorize: (actor) => inTenant(actor) || isStaff(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const [sessionHours, guestDays, flags] = await Promise.all([
      readNumber(ctx, 'iam.lab_session_max_hours'),
      readNumber(ctx, 'iam.guest_membership_max_days'),
      ctx.flags.evaluate(['iam.lab_sso'] as const),
    ]);
    if (!sessionHours.ok) return sessionHours;
    if (!guestDays.ok) return guestDays;
    const policy = await findLabAccessPolicy(ctx.tx, input.labOrgId);
    if (policy === null) return fail(IAM_ERRORS.notFound);
    const connections = await listSsoConnections(ctx.tx, input.labOrgId);
    // The TXT record a tenant must publish is derived from the stored token, so the page never invents one.
    const tokens = await sqlOf(ctx.tx)<{ id: string; verification_token: string }[]>`
      select id, verification_token from iam.sso_connection_domains where lab_org_id = ${input.labOrgId}`;
    const tokenById = new Map(tokens.map((t) => [t.id, t.verification_token]));
    const domainIds = await sqlOf(ctx.tx)<{ id: string; sso_connection_id: string; domain: string }[]>`
      select id, sso_connection_id, domain from iam.sso_connection_domains where lab_org_id = ${input.labOrgId}`;
    return ok({
      policy: {
        allowEmailLink: policy.allowEmailLink,
        allowGoogle: policy.allowGoogle,
        mfaRequiredAll: policy.mfaRequiredAll,
        sessionMaxHours: policy.sessionMaxHours,
        guestMaxDays: policy.guestMaxDays,
        defaultSessionMaxHours: sessionHours.value,
        defaultGuestMaxDays: guestDays.value,
      },
      sso: connections.map((c) => ({
        ssoConnectionId: c.ssoConnectionId,
        protocol: c.protocol,
        idpDisplayName: c.idpDisplayName,
        status: c.status,
        isEnforced: c.isEnforced,
        lastErrorCode: c.lastErrorCode,
        domains: c.domains.map((d) => {
          const row = domainIds.find((x) => x.sso_connection_id === c.ssoConnectionId && x.domain === d.domain);
          const token = row === undefined ? null : (tokenById.get(row.id) ?? null);
          return {
            ssoConnectionDomainId: row?.id ?? c.ssoConnectionId,
            domain: d.domain,
            verifiedAt: d.verifiedAt,
            record: token === null ? '' : verificationRecord(token),
          };
        }),
      })),
      ssoAvailable: flags['iam.lab_sso'] === true,
    });
  },
});

/**
 * iam.ListStaffWithTenantAccess (10 §5.2; L-19, L-21). D-82: a lab sees, read-only, which Pantheons AI staff
 * can reach its data, under which role, from when to when, and whether it was break-glass. The staff-written
 * justification text never appears — only the reference the lab can quote back at us (C16).
 *
 * The read goes through `iam.tenant_staff_access_rows`, a narrow `security definer` helper, because
 * `iam.access_grants` and `iam.staff_members` are *our* staff records and RLS hides them from a lab member.
 * Read directly the query came back empty, and L-21 renders empty as "No Pantheons AI staff currently hold
 * access to your data" — the opposite of the truth, on the page we offer as proof of C16.
 */
export const listStaffWithTenantAccess = defineQuery(ListStaffWithTenantAccess, {
  authorize: (actor) => inTenant(actor) || isStaff(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<
      { display_name: string; team: string; is_external: boolean; role_code: string; role_name: string; starts_at: Date; expires_at: Date; is_break_glass: boolean; justification_ref: string | null }[]
    >`select * from iam.tenant_staff_access_rows(${input.labOrgId}, ${input.limit})`;
    return ok({
      staff: rows.map((r) => ({
        displayName: r.display_name,
        team: r.team,
        isExternal: r.is_external,
        roleCode: r.role_code,
        roleName: r.role_name,
        startsAt: r.starts_at.toISOString(),
        expiresAt: r.expires_at.toISOString(),
        isBreakGlass: r.is_break_glass,
        justificationRef: r.justification_ref,
      })),
    });
  },
});

/**
 * iam.ListTenantsWithoutAdmin (10 §4.4 item 1): tenants nobody can get into. A `lab_access_policies` row
 * means `ProvisionLabOrgAccess` ran, so the tenant exists as far as 10 is concerned; no active membership and
 * no pending invitation means no human can reach it. That is the state the first-admin job exists to clear,
 * and the reason it must be a *recurring* job rather than a one-shot on the creation event: if 13 had not yet
 * named the first admin when the event arrived, nothing else would ever come back for it.
 */
export const listTenantsWithoutAdmin = defineQuery(ListTenantsWithoutAdmin, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ lab_org_id: string }[]>`
      select p.lab_org_id
        from iam.lab_access_policies p
       where not exists (
               select 1 from iam.lab_memberships m
                where m.lab_org_id = p.lab_org_id
                  and (m.status in ('active', 'suspended')
                       or (m.status = 'invited'
                           and exists (select 1 from iam.lab_invitations i
                                        where i.membership_id = m.id and i.status = 'pending' and i.expires_at > now()))))
       order by p.lab_org_id
       limit ${input.limit}`;
    return ok({ labOrgIds: rows.map((r) => r.lab_org_id) });
  },
});
