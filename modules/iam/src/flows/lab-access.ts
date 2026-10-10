/**
 * The application services around the lab-access commands (10 §4.4, §4.6; L-17, L-21): everything that is not
 * one transaction — generating and hashing invitation tokens and API-key secrets, and the DNS lookup that
 * proves a tenant owns a domain.
 *
 * Two values exist exactly once in their plain form, in the return value of the call that made them: the
 * invitation token (which goes into the link 22 emails) and the API key (which L-17 shows once). Neither is
 * ever stored, logged or put in an event (I-10-13).
 */
import { fail, ok, systemActor, type ActorContext, type Result } from '@pantheons/kernel';
import { GetLabOrgSetup } from '@pantheons/contracts/labs';
import { ListTenantsWithoutAdmin } from '@pantheons/contracts/iam';
import { AcceptLabInvitation, InviteLabMember, ResendLabInvitation } from '../commands/lab-members';
import { CreateApiKey, RotateApiKey } from '../commands/api-keys';
import { ConfigureSso, VerifySsoDomain } from '../commands/lab-sso';
import { IAM_ERRORS } from '../domain/errors';
import { emailInputSchema, normaliseEmail } from '../domain/email';
import { apiKeyPrefix, formatApiKey, txtRecordsProveDomain, verificationRecord, type InvitationKind } from '../domain/lab-access';
import { renderInvitationEmail } from '../domain/invitation-email';
import type { IamRuntime } from './runtime';

/** base64url over 32 random bytes: 43 characters, no padding (the token and the key secret share the shape). */
function randomSecret(rt: IamRuntime): string {
  const bytes = rt.random.bytes(32);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface InvitationSent {
  readonly membershipId: string;
  readonly invitationId: string;
  /**
   * The link token, in plain form, for this one call only. It is used to build the accept link and is then
   * dropped: it is never stored, logged, put in an event or returned to a browser (I-10-13).
   */
  readonly token: string;
  readonly roleCode: string;
  readonly expiresAt: string | null;
  /**
   * Whether the invitation email actually went out. False means the row exists and the person has no way to
   * use it — the caller shows that rather than reporting a send that did not happen.
   */
  readonly delivered: boolean;
}

/**
 * Sends the accept link. 10 sends this one itself rather than handing it to 22: see
 * `domain/invitation-email.ts` for why the token cannot leave the module. A send failure is returned, never
 * thrown and never swallowed — an invitation nobody receives is the whole bug this path exists to fix.
 */
async function sendInvitation(
  rt: IamRuntime,
  args: {
    readonly to: string;
    readonly acceptUrl: string;
    readonly orgName: string | null;
    readonly roleName: string;
    readonly expiresAt: string;
    readonly kind: InvitationKind;
    readonly resend: boolean;
    readonly idempotencyKey: string;
  },
): Promise<boolean> {
  const email = renderInvitationEmail({
    orgName: args.orgName,
    roleName: args.roleName,
    acceptUrl: args.acceptUrl,
    expiresOn: args.expiresAt.slice(0, 10),
    kind: args.kind,
    resend: args.resend,
  });
  try {
    await rt.email.send({
      from: rt.emailFrom,
      to: [args.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: args.idempotencyKey,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * The organisation's own name for the invitation (13 §5.2 `orgName`, not `legalName` and not a person).
 *
 * Read as `system`, not as the inviting admin: 13 answers `GetLabOrgSetup` to system callers only, and this
 * is 10 looking up a tenant fact in order to address its own outbound message, not a lab member reading 13's
 * data. A failure falls back to null and the template describes the organisation rather than naming it
 * wrongly — a wrong name in the first message a new lab gets from us is worse than a general one.
 */
async function organisationName(rt: IamRuntime, correlationId: string, labOrgId: string): Promise<string | null> {
  const setup = await rt.query(GetLabOrgSetup, systemActor('iam.send_invitation', correlationId), { labOrgId });
  return setup.ok ? setup.value.orgName : null;
}

/** `<base>/invite/<token>`: the app host, because an invitee who has never signed in cannot sign in on labs. */
export function acceptUrl(base: string, token: string): string {
  return `${base.replace(/\/+$/, '')}/invite/${encodeURIComponent(token)}`;
}

/** L-21 "Invite people" and L-03's guest signer. The address is normalised and hashed before the command. */
export async function inviteLabMember(
  rt: IamRuntime,
  actor: ActorContext,
  form: {
    readonly labOrgId: string;
    readonly email: string;
    readonly roleCode: string;
    readonly projectScope?: 'all' | 'selected';
    readonly projectIds?: readonly string[];
    readonly kind?: InvitationKind;
    readonly expiresAt?: string | null;
    /** Origin of the app host; the accept link is built from it. */
    readonly acceptUrlBase: string;
  },
): Promise<Result<InvitationSent>> {
  const parsed = emailInputSchema.safeParse(form.email);
  if (!parsed.success) return fail(IAM_ERRORS.invalidEmail);
  const email = normaliseEmail(parsed.data);
  const token = randomSecret(rt);
  const [emailSha256, tokenSha256] = await Promise.all([rt.hasher.hash('email', email), rt.hasher.hash('invitation_token', token)]);
  const invited = await rt.command(InviteLabMember, actor, {
    labOrgId: form.labOrgId,
    emailNormalised: email,
    emailSha256,
    tokenSha256,
    roleCode: form.roleCode,
    projectScope: form.projectScope ?? 'all',
    projectIds: [...(form.projectIds ?? [])],
    kind: form.kind ?? 'member',
    expiresAt: form.expiresAt ?? null,
  });
  if (!invited.ok) return invited;
  const delivered = await sendInvitation(rt, {
    to: email,
    acceptUrl: acceptUrl(form.acceptUrlBase, token),
    orgName: await organisationName(rt, actor.correlationId, form.labOrgId),
    roleName: invited.value.roleName,
    expiresAt: invited.value.invitationExpiresAt,
    kind: form.kind ?? 'member',
    resend: false,
    idempotencyKey: invited.value.invitationId,
  });
  return ok({ ...invited.value, token, delivered });
}

/** L-21 "Resend". A new token, so a link that leaked stops working the moment the admin resends. */
export async function resendLabInvitation(
  rt: IamRuntime,
  actor: ActorContext,
  invitationId: string,
  acceptUrlBase: string,
): Promise<Result<{ invitationId: string; token: string; sendCount: number; delivered: boolean }>> {
  const token = randomSecret(rt);
  const tokenSha256 = await rt.hasher.hash('invitation_token', token);
  const resent = await rt.command(ResendLabInvitation, actor, { invitationId, tokenSha256 });
  if (!resent.ok) return resent;
  const delivered = await sendInvitation(rt, {
    to: resent.value.emailNormalised,
    acceptUrl: acceptUrl(acceptUrlBase, token),
    orgName: await organisationName(rt, actor.correlationId, resent.value.labOrgId),
    roleName: resent.value.roleName,
    expiresAt: resent.value.invitationExpiresAt,
    kind: resent.value.kind,
    resend: true,
    // The send count makes the key new each time, so a resend is not deduplicated as the first send.
    idempotencyKey: `${resent.value.invitationId}:${resent.value.sendCount}`,
  });
  return ok({ invitationId: resent.value.invitationId, token, sendCount: resent.value.sendCount, delivered });
}

/**
 * `iam.invite_pending_first_admins` (10 §4.4 item 1, §7). The job that stops a new tenant being created with
 * nobody able to get into it.
 *
 * `ProvisionLabOrgAccess` creates the tenant's policy on `labs.lab_org.created` and reports whether 13 could
 * name a first admin — but it cannot invite one, because an invitation needs a token, and minting a token
 * needs `random` and `hasher`, which a command environment does not have. A flow does. So the invitation is
 * made here, as a recurring sweep rather than a one-shot on the event: if 13 had not registered the first
 * admin by the time the event arrived, nothing would ever come back for that tenant.
 *
 * A tenant appears in `ListTenantsWithoutAdmin` only while **nobody** can reach it — no active member and no
 * live invitation — so the sweep is idempotent: once the invitation exists the tenant stops being listed.
 */
export async function inviteFirstAdmins(
  rt: IamRuntime,
  correlationId: string,
  options: { readonly acceptUrlBase: string; readonly limit?: number },
): Promise<Result<{ considered: number; invited: number; waitingOnLabs: number; notDelivered: number }>> {
  const system = systemActor('iam.invite_pending_first_admins', correlationId);
  const tenants = await rt.query(ListTenantsWithoutAdmin, system, { limit: options.limit ?? 50 });
  if (!tenants.ok) return tenants;
  let invited = 0;
  let waitingOnLabs = 0;
  let notDelivered = 0;
  for (const labOrgId of tenants.value.labOrgIds) {
    const setup = await rt.query(GetLabOrgSetup, system, { labOrgId });
    const address = setup.ok ? (setup.value.firstAdmin?.email ?? null) : null;
    // No admin registered yet is a normal state, not a failure: the next sweep looks again.
    if (address === null) {
      waitingOnLabs += 1;
      continue;
    }
    const sent = await inviteLabMember(rt, system, {
      labOrgId,
      email: address,
      roleCode: 'lab_admin',
      kind: 'member',
      acceptUrlBase: options.acceptUrlBase,
    });
    if (!sent.ok) continue;
    invited += 1;
    if (!sent.value.delivered) notDelivered += 1;
  }
  return ok({ considered: tenants.value.labOrgIds.length, invited, waitingOnLabs, notDelivered });
}

/** S-05: the invitee opens the link. The token is hashed here and compared in the database, never looked up in clear. */
export async function acceptLabInvitation(rt: IamRuntime, actor: ActorContext, token: string): Promise<Result<{ membershipId: string; labOrgId: string; roleCode: string; requiresMfa: boolean }>> {
  if (token.trim() === '') return fail(IAM_ERRORS.notFound);
  const tokenSha256 = await rt.hasher.hash('invitation_token', token.trim());
  return rt.command(AcceptLabInvitation, actor, { tokenSha256 });
}

export interface CreatedApiKey {
  readonly apiKeyId: string;
  /** `pak_<8>_<43>`: shown once on L-17 and never recoverable afterwards. */
  readonly key: string;
  readonly keyPrefix: string;
  readonly expiresAt: string;
}

/** L-17 "Create key". The secret is generated and hashed here; the command stores only the hash. */
export async function createApiKey(
  rt: IamRuntime,
  actor: ActorContext,
  form: {
    readonly labOrgId: string;
    readonly name: string;
    readonly scopes: readonly ('items:write' | 'deliveries:read' | 'quality:read' | 'standards:read')[];
    readonly projectScope?: 'all' | 'selected';
    readonly projectIds?: readonly string[];
    readonly ipAllowlist?: readonly string[];
    readonly expiresAt?: string | null;
  },
): Promise<Result<CreatedApiKey>> {
  const prefix = apiKeyPrefix((n) => rt.random.bytes(n));
  const secret = randomSecret(rt);
  const secretSha256 = await rt.hasher.hash('api_key_secret', secret);
  const created = await rt.command(CreateApiKey, actor, {
    labOrgId: form.labOrgId,
    name: form.name,
    keyPrefix: prefix,
    secretSha256,
    scopes: [...form.scopes],
    projectScope: form.projectScope ?? 'all',
    projectIds: [...(form.projectIds ?? [])],
    ipAllowlist: [...(form.ipAllowlist ?? [])],
    expiresAt: form.expiresAt ?? null,
  });
  if (!created.ok) return created;
  return ok({ apiKeyId: created.value.apiKeyId, key: formatApiKey(prefix, secret), keyPrefix: prefix, expiresAt: created.value.expiresAt });
}

/** L-17 "Rotate". The old key keeps working for a bounded overlap, which the result states. */
export async function rotateApiKey(rt: IamRuntime, actor: ActorContext, apiKeyId: string): Promise<Result<CreatedApiKey & { oldKeyStopsAt: string }>> {
  const prefix = apiKeyPrefix((n) => rt.random.bytes(n));
  const secret = randomSecret(rt);
  const secretSha256 = await rt.hasher.hash('api_key_secret', secret);
  const rotated = await rt.command(RotateApiKey, actor, { apiKeyId, keyPrefix: prefix, secretSha256 });
  if (!rotated.ok) return rotated;
  return ok({
    apiKeyId: rotated.value.apiKeyId,
    key: formatApiKey(prefix, secret),
    keyPrefix: prefix,
    expiresAt: rotated.value.oldKeyStopsAt,
    oldKeyStopsAt: rotated.value.oldKeyStopsAt,
  });
}

/** L-21 "Set up SSO": one verification token per claimed domain, generated here and shown as a TXT record. */
export async function configureSso(
  rt: IamRuntime,
  actor: ActorContext,
  form: { readonly labOrgId: string; readonly protocol?: 'saml' | 'oidc'; readonly idpDisplayName: string; readonly domains: readonly string[]; readonly jitRoleCode?: string | null },
): Promise<Result<{ ssoConnectionId: string; domains: readonly { domain: string; record: string }[] }>> {
  const tokens = form.domains.map(() => randomSecret(rt).slice(0, 32));
  return rt.command(ConfigureSso, actor, {
    labOrgId: form.labOrgId,
    protocol: form.protocol ?? 'saml',
    idpDisplayName: form.idpDisplayName,
    domains: [...form.domains],
    jitRoleCode: form.jitRoleCode ?? null,
    verificationTokens: tokens,
  });
}

/**
 * L-21 "Check my DNS". The lookup happens here, before any transaction (00 §10), and the command records the
 * result. Without a `dns` port the check cannot be made, so it fails closed rather than claiming a pass.
 */
export async function verifySsoDomain(
  rt: IamRuntime,
  actor: ActorContext,
  args: { readonly domainId: string; readonly domain: string; readonly verificationToken: string },
): Promise<Result<{ domainId: string; verified: boolean; connectionActive: boolean }>> {
  const dns = rt.dns;
  if (dns === undefined) return fail({ ...IAM_ERRORS.dnsNotFound, details: { reason: 'dns_port_not_configured', expected: verificationRecord(args.verificationToken) } });
  const records = await dns.lookupTxt(args.domain);
  const found = records !== null && txtRecordsProveDomain(records, args.verificationToken);
  return rt.command(VerifySsoDomain, actor, { domainId: args.domainId, recordFound: found });
}
