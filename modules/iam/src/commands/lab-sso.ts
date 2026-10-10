/**
 * Lab SSO (10 §3.6, §4.4, §5.1; L-21). SAML first, behind the flag `iam.lab_sso`, because it needs Supabase
 * Pro (`02` row 6, OI-2) — a lab that asks before then gets `IAM.SSO_NOT_AVAILABLE`, not a half-built screen.
 *
 * The control that matters is I-10-17: **enforcing SSO cannot lock a tenant out.** An admin must have signed
 * in through the IdP recently before enforcement can be switched on, and guests keep email-link sign-in so a
 * signer invited for one SOW is never caught by it.
 */
import { defineCommand, fail, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { IamSsoConnectionChanged } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { domainSchema, mayEnforceSso, SSO_PROTOCOLS, verificationRecord } from '../domain/lab-access';
import { recordAudit } from '../infra/audit';
import { findLabRole } from '../infra/lab-members-repo';
import {
  addSsoDomain,
  countUnverifiedDomains,
  findSsoConnection,
  findSsoDomain,
  insertSsoConnection,
  markSsoDomainVerified,
  revokeNonSsoLabSessions,
  setSsoConnectionStatus,
} from '../infra/sso-repo';
import { updateLabAccessPolicy } from '../infra/lab-members-repo';
import { findLabAccessPolicy } from '../infra/lab-access-repo';
import { isSignedIn } from './authorize';
import type { CommandContext } from '@pantheons/kernel';

/** How recently an admin must have proved the IdP works before enforcement may be switched on (I-10-17). */
const ENFORCEMENT_PROOF_HOURS = 24;

async function mayConfigureOrg(ctx: CommandContext, labOrgId: string): Promise<boolean> {
  if (isSystem(ctx.actor)) return true;
  if (ctx.actor.kind !== 'lab_member') return false;
  const rows = await (await import('@pantheons/db')).sqlOf(ctx.tx)<{ allowed: boolean }[]>`
    select app.has_lab_permission(${labOrgId}, 'org:configure') as allowed`;
  return rows[0]?.allowed ?? false;
}

async function ssoAvailable(ctx: CommandContext): Promise<boolean> {
  const flags = await ctx.flags.evaluate(['iam.lab_sso'] as const);
  return flags['iam.lab_sso'] === true;
}

/**
 * iam.ConfigureSso (10 §3.6, §5.1): the draft connection and the domains it claims. Each domain gets a
 * verification token the tenant publishes as a DNS TXT record; a domain already claimed by another tenant is
 * refused by the unique index, not by a read-then-write race (`IAM.DOMAIN_CLAIMED`).
 */
export const ConfigureSso = defineCommand({
  name: 'iam.ConfigureSso',
  input: z.object({
    labOrgId: z.uuid(),
    protocol: z.enum(SSO_PROTOCOLS).default('saml'),
    idpDisplayName: z.string().trim().min(1).max(80),
    domains: z.array(domainSchema).min(1).max(20),
    jitRoleCode: z.string().min(1).max(64).nullable().default(null),
    verificationTokens: z.array(z.string().min(8).max(64)).min(1).max(20),
  }),
  output: z.object({
    ssoConnectionId: z.uuid(),
    domains: z.array(z.object({ domain: z.string(), record: z.string() })),
  }),
  consequential: false,
  errors: [IAM_ERRORS.ssoNotAvailable.code, IAM_ERRORS.domainClaimed.code, IAM_ERRORS.notAMember.code, IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    if (!(await ssoAvailable(ctx))) return fail(IAM_ERRORS.ssoNotAvailable);
    if (!(await mayConfigureOrg(ctx, input.labOrgId))) return fail(IAM_ERRORS.notAMember);
    if (input.verificationTokens.length !== input.domains.length) return fail(IAM_ERRORS.invalidState);
    // No default is assumed: an admin chooses the role just-in-time members get, or nobody is provisioned.
    let jitRoleId: string | null = null;
    if (input.jitRoleCode !== null) {
      const role = await findLabRole(ctx.tx, input.jitRoleCode);
      if (role === null) return fail(IAM_ERRORS.notFound);
      jitRoleId = role.roleId;
    }

    return ctx.asWriter('iam', async (w) => {
      const ssoConnectionId = await insertSsoConnection(w, {
        labOrgId: input.labOrgId,
        protocol: input.protocol,
        idpDisplayName: input.idpDisplayName,
        jitRoleId,
      });
      const domains: { domain: string; record: string }[] = [];
      for (const [index, domain] of input.domains.entries()) {
        const token = input.verificationTokens[index] as string;
        const added = await addSsoDomain(w, { labOrgId: input.labOrgId, ssoConnectionId, domain, verificationToken: token });
        if (added === 'claimed') return fail({ ...IAM_ERRORS.domainClaimed, details: { domain } });
        domains.push({ domain, record: verificationRecord(token) });
      }
      await recordAudit(w, {
        action: 'create',
        objectType: 'sso_connection',
        objectId: ssoConnectionId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        labOrgId: input.labOrgId,
        details: { change: 'configured', protocol: input.protocol, domains: domains.length },
        clientVisibility: 'visible',
      });
      return ok({ ssoConnectionId, domains });
    });
  },
});

/**
 * iam.SubmitSsoConnection (10 §3.6, §5.1): the IdP metadata was accepted and a Supabase SSO provider exists.
 * The provider is created by the flow **before** this command (a provider call never runs inside a
 * transaction, 00 §10); the reference it returns is passed in.
 */
export const SubmitSsoConnection = defineCommand({
  name: 'iam.SubmitSsoConnection',
  input: z.object({ ssoConnectionId: z.uuid(), providerRef: z.string().min(1).max(200) }),
  output: z.object({ ssoConnectionId: z.uuid(), status: z.literal('verifying') }),
  consequential: false,
  errors: [IAM_ERRORS.ssoNotAvailable.code, IAM_ERRORS.notAMember.code, IAM_ERRORS.notFound.code, IAM_ERRORS.invalidState.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    if (!(await ssoAvailable(ctx))) return fail(IAM_ERRORS.ssoNotAvailable);
    const connection = await findSsoConnection(ctx.tx, input.ssoConnectionId);
    if (connection === null) return fail(IAM_ERRORS.notFound);
    if (!(await mayConfigureOrg(ctx, connection.labOrgId))) return fail(IAM_ERRORS.notAMember);
    if (connection.status !== 'draft' && connection.status !== 'disabled') return fail(IAM_ERRORS.invalidState);
    return ctx.asWriter('iam', async (w) => {
      if (!(await setSsoConnectionStatus(w, input.ssoConnectionId, { status: 'verifying', providerRef: input.providerRef, lastErrorCode: null }))) {
        return fail(IAM_ERRORS.invalidState);
      }
      await recordAudit(w, {
        action: 'edit',
        objectType: 'sso_connection',
        objectId: input.ssoConnectionId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        labOrgId: connection.labOrgId,
        details: { change: 'submitted' },
        clientVisibility: 'visible',
      });
      return ok({ ssoConnectionId: input.ssoConnectionId, status: 'verifying' as const });
    });
  },
});

/**
 * iam.VerifySsoDomain (10 §3.6, §5.1). The DNS lookup happens in the flow, before the transaction; this
 * command records the result. The connection becomes `active` only when **every** claimed domain is verified.
 */
export const VerifySsoDomain = defineCommand({
  name: 'iam.VerifySsoDomain',
  input: z.object({ domainId: z.uuid(), recordFound: z.boolean() }),
  output: z.object({ domainId: z.uuid(), verified: z.boolean(), connectionActive: z.boolean() }),
  consequential: false,
  errors: [IAM_ERRORS.dnsNotFound.code, IAM_ERRORS.notAMember.code, IAM_ERRORS.notFound.code],
  authorize: (actor) => isSignedIn(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const domain = await findSsoDomain(ctx.tx, input.domainId);
    if (domain === null) return fail(IAM_ERRORS.notFound);
    if (!(await mayConfigureOrg(ctx, domain.labOrgId))) return fail(IAM_ERRORS.notAMember);
    if (!input.recordFound) return fail({ ...IAM_ERRORS.dnsNotFound, details: { expected: verificationRecord(domain.verificationToken) } });

    return ctx.asWriter('iam', async (w) => {
      await markSsoDomainVerified(w, input.domainId);
      const outstanding = await countUnverifiedDomains(w, domain.ssoConnectionId);
      const connectionActive = outstanding === 0;
      if (connectionActive) await setSsoConnectionStatus(w, domain.ssoConnectionId, { status: 'active', lastErrorCode: null });
      await recordAudit(w, {
        action: 'edit',
        objectType: 'sso_connection',
        objectId: domain.ssoConnectionId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        ...(ctx.actor.job === undefined ? {} : { actorJob: ctx.actor.job }),
        labOrgId: domain.labOrgId,
        details: { change: 'domain_verified', domain: domain.domain, outstanding },
        clientVisibility: 'visible',
      });
      if (connectionActive) {
        const emitted = await ctx.emit(
          IamSsoConnectionChanged,
          {
            lab_org_id: formatTypedId('lab', domain.labOrgId),
            sso_connection_id: formatTypedId('sso', domain.ssoConnectionId),
            status: 'active',
            is_enforced: false,
          },
          { aggregateId: domain.ssoConnectionId, tenantId: domain.labOrgId },
        );
        if (!emitted.ok) return emitted;
      }
      return ok({ domainId: input.domainId, verified: true, connectionActive });
    });
  },
});

/**
 * iam.SetSsoEnforcement (10 §3.6, §5.1; I-10-17). Turning enforcement **on** requires a successful admin
 * sign-in through this IdP in the last 24 hours, and ends every non-SSO lab session except guests'. Turning
 * it **off** needs no proof: letting people back in is never the dangerous direction.
 */
export const SetSsoEnforcement = defineCommand({
  name: 'iam.SetSsoEnforcement',
  input: z.object({ ssoConnectionId: z.uuid(), enforced: z.boolean() }),
  output: z.object({ ssoConnectionId: z.uuid(), enforced: z.boolean(), sessionsRevoked: z.number().int().nonnegative() }),
  consequential: false,
  errors: [IAM_ERRORS.ssoUntested.code, IAM_ERRORS.ssoNotAvailable.code, IAM_ERRORS.notAMember.code, IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    if (!(await ssoAvailable(ctx))) return fail(IAM_ERRORS.ssoNotAvailable);
    const connection = await findSsoConnection(ctx.tx, input.ssoConnectionId);
    if (connection === null) return fail(IAM_ERRORS.notFound);
    if (!(await mayConfigureOrg(ctx, connection.labOrgId))) return fail(IAM_ERRORS.notAMember);
    if (
      input.enforced &&
      !mayEnforceSso({ status: connection.status, lastAdminSsoSignInAt: connection.lastAdminSsoSignInAt, now: ctx.now, withinHours: ENFORCEMENT_PROOF_HOURS })
    ) {
      return fail({ ...IAM_ERRORS.ssoUntested, details: { withinHours: ENFORCEMENT_PROOF_HOURS } });
    }

    return ctx.asWriter('iam', async (w) => {
      if (!(await setSsoConnectionStatus(w, input.ssoConnectionId, { isEnforced: input.enforced }))) return fail(IAM_ERRORS.invalidState);
      let sessions: string[] = [];
      if (input.enforced) {
        // Email-link sign-in goes off for non-guests, and their current sessions end, so nobody keeps a
        // session the new policy would not have issued. Guests keep their link (L-03).
        const policy = await findLabAccessPolicy(w, connection.labOrgId);
        await updateLabAccessPolicy(w, connection.labOrgId, {
          allowGoogle: false,
          mfaRequiredAll: policy?.mfaRequiredAll ?? false,
          sessionMaxHours: policy?.sessionMaxHours ?? null,
          guestMaxDays: policy?.guestMaxDays ?? null,
        });
        sessions = await revokeNonSsoLabSessions(w, connection.labOrgId);
      }
      await recordAudit(w, {
        action: 'permission_change',
        objectType: 'sso_connection',
        objectId: input.ssoConnectionId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        labOrgId: connection.labOrgId,
        details: { change: input.enforced ? 'enforced' : 'enforcement_lifted', sessions_revoked: sessions.length },
        clientVisibility: 'visible',
      });
      const emitted = await ctx.emit(
        IamSsoConnectionChanged,
        {
          lab_org_id: formatTypedId('lab', connection.labOrgId),
          sso_connection_id: formatTypedId('sso', input.ssoConnectionId),
          status: connection.status,
          is_enforced: input.enforced,
        },
        { aggregateId: input.ssoConnectionId, tenantId: connection.labOrgId },
      );
      if (!emitted.ok) return emitted;
      return ok({ ssoConnectionId: input.ssoConnectionId, enforced: input.enforced, sessionsRevoked: sessions.length });
    });
  },
});

/** iam.DisableSso (10 §3.6, §5.1): only once enforcement is lifted, so nobody is left with no way in. */
export const DisableSso = defineCommand({
  name: 'iam.DisableSso',
  input: z.object({ ssoConnectionId: z.uuid() }),
  output: z.object({ ssoConnectionId: z.uuid(), providerRef: z.string().nullable() }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code, IAM_ERRORS.notAMember.code, IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const connection = await findSsoConnection(ctx.tx, input.ssoConnectionId);
    if (connection === null) return fail(IAM_ERRORS.notFound);
    if (!(await mayConfigureOrg(ctx, connection.labOrgId))) return fail(IAM_ERRORS.notAMember);
    if (connection.isEnforced) return fail({ ...IAM_ERRORS.invalidState, details: { reason: 'lift_enforcement_first' } });
    return ctx.asWriter('iam', async (w) => {
      // Email-link sign-in goes back on, so the tenant always has a way in once the IdP is gone.
      const policy = await findLabAccessPolicy(w, connection.labOrgId);
      await updateLabAccessPolicy(w, connection.labOrgId, {
        allowGoogle: policy?.allowGoogle ?? false,
        mfaRequiredAll: policy?.mfaRequiredAll ?? false,
        sessionMaxHours: policy?.sessionMaxHours ?? null,
        guestMaxDays: policy?.guestMaxDays ?? null,
      });
      if (!(await setSsoConnectionStatus(w, input.ssoConnectionId, { status: 'disabled', isEnforced: false }))) return fail(IAM_ERRORS.invalidState);
      await recordAudit(w, {
        action: 'permission_change',
        objectType: 'sso_connection',
        objectId: input.ssoConnectionId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        labOrgId: connection.labOrgId,
        details: { change: 'disabled' },
        clientVisibility: 'visible',
      });
      const emitted = await ctx.emit(
        IamSsoConnectionChanged,
        {
          lab_org_id: formatTypedId('lab', connection.labOrgId),
          sso_connection_id: formatTypedId('sso', input.ssoConnectionId),
          status: 'disabled',
          is_enforced: false,
        },
        { aggregateId: input.ssoConnectionId, tenantId: connection.labOrgId },
      );
      if (!emitted.ok) return emitted;
      return ok({ ssoConnectionId: input.ssoConnectionId, providerRef: connection.providerRef });
    });
  },
});
