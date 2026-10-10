'use server';
/**
 * Module 10's lab-portal Server Actions (L-17 API keys, L-21 access control): read the form → one flow or
 * command → redirect, so every control works with JavaScript off (37 §10). Each action re-resolves the actor;
 * the command's own `org:configure` / `api_keys:configure` check and RLS make a forged id do nothing.
 *
 * Two exceptions redirect nowhere: creating and rotating an API key return the key itself, which must never
 * appear in a URL (I-10-13). Those two are `useActionState` actions and are the page's only client island.
 *
 * Errors travel as `?error=<CODE>`; nothing personal and no secret ever goes in a query string.
 */
import { redirect } from 'next/navigation';
import {
  ChangeLabMemberRole,
  DisableSso,
  ReinstateLabMember,
  RemoveLabMember,
  RevokeApiKey,
  RevokeLabInvitation,
  SetLabAccessPolicy,
  SetSsoEnforcement,
  SuspendLabMember,
  API_KEY_SCOPES,
  configureSso,
  createApiKey,
  inviteLabMember,
  resendLabInvitation,
  rotateApiKey,
  verifySsoDomain,
  type ApiKeyScope,
} from '@pantheons/iam';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { getServerEnv } from '@/server/env';
import { runCommand } from '@/server/composition';
import { iamRuntime } from '@/server/iam-runtime';
import { t, tError } from './messages';
import { noKey, type KeyState } from './state';

const MEMBERS = '/settings/members';
const API = '/settings/api';

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};
const checked = (form: FormData, name: string): boolean => form.get(name) === 'on' || form.get(name) === 'true';
const lines = (form: FormData, name: string): string[] =>
  str(form, name)
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
const int = (form: FormData, name: string): number | null => {
  const raw = str(form, name);
  if (raw === '') return null;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : null;
};

/** Post/redirect/get: one notice or one error code, and never the lab org id or an address. */
async function finish(path: string, result: Result<unknown>, notice: string): Promise<never> {
  // L-17 is shared with 22's webhook sections, which read `notice` and `error`; 10's keys section uses its own
  // two parameters so neither half renders the other half's message against its own catalogue.
  const [ok, bad] = path === API ? (['keyNotice', 'keyError'] as const) : (['notice', 'error'] as const);
  if (result.ok) redirect(`${path}?${ok}=${notice}`);
  const error = (result as { error: AppError }).error;
  redirect(`${path}?${bad}=${encodeURIComponent(error.code)}`);
}

/** The lab org on the session, never a value the form could set: a tenant id in a form is a tenancy hole. */
function tenant(actor: ActorContext): string {
  const labOrgId = actor.labOrgId;
  if (labOrgId === undefined) redirect(`${MEMBERS}?error=IAM.NOT_A_MEMBER`);
  return labOrgId;
}

// ------------------------------------------------------------------------------------------------ L-21 people

export async function inviteLabMemberAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  const kind = str(form, 'kind') === 'guest' ? 'guest' : 'member';
  const expiresAt = str(form, 'expiresAt');
  // The token comes back in plain form and goes nowhere but 22's invitation email (I-10-13).
  const result = await inviteLabMember(iamRuntime(), actor, {
    labOrgId: tenant(actor),
    email: str(form, 'email'),
    roleCode: str(form, 'roleCode'),
    kind,
    // A date input gives a civil date; the end of that day is what an admin means by "access ends then".
    expiresAt: expiresAt === '' ? null : `${expiresAt}T23:59:59.000Z`,
    // The accept link lands on the app host: an invitee with no account cannot sign in on labs (10 §4.1).
    acceptUrlBase: getServerEnv().APP_ORIGIN ?? '',
  });
  // The row exists either way; "invited" would be a lie if the email never left, so the two are separate.
  await finish(MEMBERS, result, result.ok && !result.value.delivered ? 'invited_not_sent' : 'invited');
}

export async function resendLabInvitationAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  const resent = await resendLabInvitation(iamRuntime(), actor, str(form, 'invitationId'), getServerEnv().APP_ORIGIN ?? '');
  await finish(MEMBERS, resent, resent.ok && !resent.value.delivered ? 'invited_not_sent' : 'resent');
}

export async function revokeLabInvitationAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  await finish(MEMBERS, await runCommand(RevokeLabInvitation, actor, { invitationId: str(form, 'invitationId') }), 'revoked');
}

export async function changeLabMemberRoleAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  const result = await runCommand(ChangeLabMemberRole, actor, {
    membershipId: str(form, 'membershipId'),
    roleCode: str(form, 'roleCode'),
    projectScope: 'all',
    projectIds: [],
    lockVersion: int(form, 'lockVersion') ?? 0,
  });
  await finish(MEMBERS, result, 'role_changed');
}

export async function suspendLabMemberAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  await finish(MEMBERS, await runCommand(SuspendLabMember, actor, { membershipId: str(form, 'membershipId'), lockVersion: int(form, 'lockVersion'), reason: null }), 'suspended');
}

export async function reinstateLabMemberAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  await finish(MEMBERS, await runCommand(ReinstateLabMember, actor, { membershipId: str(form, 'membershipId'), lockVersion: int(form, 'lockVersion'), reason: null }), 'reinstated');
}

export async function removeLabMemberAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  // Revoking the person's keys is the admin's choice: removing someone should not silently stop a pipeline.
  const result = await runCommand(RemoveLabMember, actor, {
    membershipId: str(form, 'membershipId'),
    revokeKeys: checked(form, 'revokeKeys'),
    lockVersion: int(form, 'lockVersion'),
  });
  await finish(MEMBERS, result, 'removed');
}

// ------------------------------------------------------------------- L-21 sign-in policy and single sign-on

export async function setLabAccessPolicyAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  const result = await runCommand(SetLabAccessPolicy, actor, {
    labOrgId: tenant(actor),
    allowGoogle: checked(form, 'allowGoogle'),
    mfaRequiredAll: checked(form, 'mfaRequiredAll'),
    sessionMaxHours: int(form, 'sessionMaxHours'),
    guestMaxDays: int(form, 'guestMaxDays'),
  });
  await finish(MEMBERS, result, 'policy');
}

export async function configureSsoAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  const jitRoleCode = str(form, 'jitRoleCode');
  const result = await configureSso(iamRuntime(), actor, {
    labOrgId: tenant(actor),
    protocol: str(form, 'protocol') === 'oidc' ? 'oidc' : 'saml',
    idpDisplayName: str(form, 'idpDisplayName'),
    domains: lines(form, 'domains'),
    jitRoleCode: jitRoleCode === '' ? null : jitRoleCode,
  });
  await finish(MEMBERS, result, 'sso_configured');
}

export async function verifySsoDomainAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  // The record the page showed is passed back so the lookup checks the token the tenant was actually given.
  const result = await verifySsoDomain(iamRuntime(), actor, {
    domainId: str(form, 'domainId'),
    domain: str(form, 'domain'),
    verificationToken: str(form, 'verificationToken'),
  });
  await finish(MEMBERS, result, 'sso_verified');
}

export async function setSsoEnforcementAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  const enforced = checked(form, 'enforced');
  const result = await runCommand(SetSsoEnforcement, actor, { ssoConnectionId: str(form, 'ssoConnectionId'), enforced });
  await finish(MEMBERS, result, enforced ? 'sso_enforced' : 'sso_relaxed');
}

export async function disableSsoAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(MEMBERS);
  await finish(MEMBERS, await runCommand(DisableSso, actor, { ssoConnectionId: str(form, 'ssoConnectionId') }), 'sso_disabled');
}

// ------------------------------------------------------------------------------------------- L-17 API keys

const isScope = (value: string): value is ApiKeyScope => (API_KEY_SCOPES as readonly string[]).includes(value);

export async function createApiKeyAction(_previous: KeyState, form: FormData): Promise<KeyState> {
  const { actor } = await requireActor(API);
  const labOrgId = actor.labOrgId;
  if (labOrgId === undefined) return { ...noKey, errorText: tError('IAM.NOT_A_MEMBER') };
  const days = int(form, 'expiresInDays');
  const result = await createApiKey(iamRuntime(), actor, {
    labOrgId,
    name: str(form, 'name'),
    scopes: form.getAll('scopes').filter((v): v is string => typeof v === 'string').filter(isScope),
    ipAllowlist: lines(form, 'ipAllowlist'),
    expiresAt: days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString(),
  });
  if (!result.ok) return { ...noKey, errorText: tError(result.error.code) };
  return { key: result.value.key, overlapText: null, errorText: null };
}

export async function rotateApiKeyAction(_previous: KeyState, form: FormData): Promise<KeyState> {
  const { actor } = await requireActor(API);
  const result = await rotateApiKey(iamRuntime(), actor, str(form, 'apiKeyId'));
  if (!result.ok) return { ...noKey, errorText: tError(result.error.code) };
  // The sentence is built here: the client island may not be handed a formatter, and only the server knows
  // the catalogue and the viewer's time zone.
  const overlapText = t('L-17.keys.rotate.overlap', { date: formatDate(result.value.oldKeyStopsAt, { timeZone: actor.timeZone }) });
  return { key: result.value.key, overlapText, errorText: null };
}

export async function revokeApiKeyAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(API);
  await finish(API, await runCommand(RevokeApiKey, actor, { apiKeyId: str(form, 'apiKeyId'), reason: 'user_revoked' }), 'key_revoked');
}
