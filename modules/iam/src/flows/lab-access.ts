/**
 * The application services around the lab-access commands (10 §4.4, §4.6; L-17, L-21): everything that is not
 * one transaction — generating and hashing invitation tokens and API-key secrets, and the DNS lookup that
 * proves a tenant owns a domain.
 *
 * Two values exist exactly once in their plain form, in the return value of the call that made them: the
 * invitation token (which goes into the link 22 emails) and the API key (which L-17 shows once). Neither is
 * ever stored, logged or put in an event (I-10-13).
 */
import { fail, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { AcceptLabInvitation, InviteLabMember, ResendLabInvitation } from '../commands/lab-members';
import { CreateApiKey, RotateApiKey } from '../commands/api-keys';
import { ConfigureSso, VerifySsoDomain } from '../commands/lab-sso';
import { IAM_ERRORS } from '../domain/errors';
import { emailInputSchema, normaliseEmail } from '../domain/email';
import { apiKeyPrefix, formatApiKey, txtRecordsProveDomain, verificationRecord, type InvitationKind } from '../domain/lab-access';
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
  /** The link token, in plain form, for this one call only: 22 puts it in the email and we never keep it. */
  readonly token: string;
  readonly roleCode: string;
  readonly expiresAt: string | null;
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
  return ok({ ...invited.value, token });
}

/** L-21 "Resend". A new token, so a link that leaked stops working the moment the admin resends. */
export async function resendLabInvitation(rt: IamRuntime, actor: ActorContext, invitationId: string): Promise<Result<{ invitationId: string; token: string; sendCount: number }>> {
  const token = randomSecret(rt);
  const tokenSha256 = await rt.hasher.hash('invitation_token', token);
  const resent = await rt.command(ResendLabInvitation, actor, { invitationId, tokenSha256 });
  if (!resent.ok) return resent;
  return ok({ invitationId: resent.value.invitationId, token, sendCount: resent.value.sendCount });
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
