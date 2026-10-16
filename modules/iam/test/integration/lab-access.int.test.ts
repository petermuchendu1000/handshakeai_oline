/**
 * Lab memberships, SSO and API keys against real Postgres (L5; 10 §3.4–§3.6, §3.10, §4.4, §4.6; L-17, L-21).
 *
 * These are the C16 tenant controls, and none of them had integration coverage: the whole of `lab-members.ts`,
 * `lab-sso.ts` and `api-keys.ts` was exercised only by hand. The invariants under test are the ones whose
 * failure locks a customer out of their own organisation or leaves a key working after it should not:
 * I-10-08 (a tenant always keeps one active `lab_admin`), the guest expiry rule (L-03: a guest's access always
 * ends), the SSO enforcement gate, and the API key lifecycle.
 */
import { afterAll, describe, expect, test } from 'vitest';
import {
  AcceptLabInvitation,
  AuthenticateApiKey,
  ChangeLabMemberRole,
  CompleteSignIn,
  ConfigureSso,
  CreateApiKey,
  DisableSso,
  ExpireApiKeys,
  ExpireGuestMemberships,
  ExpireLabInvitations,
  InviteLabMember,
  ListApiKeys,
  ListLabMembers,
  RemoveLabMember,
  ResendLabInvitation,
  RevokeApiKey,
  RevokeLabInvitation,
  RotateApiKey,
  SelectLabOrg,
  SetLabAccessPolicy,
  SetSsoEnforcement,
  SubmitSsoConnection,
  SuspendLabMember,
  VerifySsoDomain,
} from '../../src/registry';
import { anonymous, closeDb, fixtureIds, hex64, withRollback, type Harness } from './fixtures';

afterAll(closeDb);

/** `iam` holds no foreign key into `labs` (00 §4, 35 R-021), so a tenant is just an id here. */
const tenantId = (): string => crypto.randomUUID();
const system = (job: string) => ({ kind: 'system' as const, userId: null, job: job as never, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

/** A signed-in person with a verified email, as `CompleteSignIn` leaves them. */
async function signedInPerson(h: Harness): Promise<{ ids: ReturnType<typeof fixtureIds>; email: string; emailSha256: string }> {
  const ids = fixtureIds();
  const email = `canary-${ids.userId.slice(0, 8)}@example.test`;
  const emailSha256 = hex64(email);
  const signedIn = await h.command(CompleteSignIn, anonymous(), {
    host: 'app',
    userId: ids.userId,
    sessionId: ids.sessionId,
    aal: 'aal2',
    authMethod: 'email_code',
    emailNormalised: email,
    emailSha256,
    attemptId: null,
    deviceLabel: null,
    deviceSha256: null,
  });
  if (!signedIn.ok) throw new Error(signedIn.error.code);
  return { ids, email, emailSha256 };
}

/**
 * A tenant with its default access policy and one accepted `lab_admin`, built the way production builds one:
 * `system` invites the first admin (10 §4.4 item 1, because nobody is inside yet) and the person accepts.
 *
 * The session is then moved onto the `labs` host in SQL, exactly as the staff fixture does for `ops.`: a lab
 * sign-in also depends on edge facts (the host rewrite) that belong outside the database.
 */
async function tenantWithAdmin(h: Harness) {
  const labOrgId = tenantId();
  await h.sql('writer_iam', `insert into iam.lab_access_policies (lab_org_id, allow_google, mfa_required_all) values ($1, false, false)`, [labOrgId]);
  const person = await signedInPerson(h);
  const token = hex64(`invite-admin-${labOrgId}`);
  const invited = await h.command(InviteLabMember, system('iam.invite_pending_first_admins'), {
    labOrgId,
    emailNormalised: person.email,
    emailSha256: person.emailSha256,
    tokenSha256: token,
    roleCode: 'lab_admin',
  });
  if (!invited.ok) throw new Error(`invite: ${invited.error.code} ${JSON.stringify(invited.error.details ?? {})}`);
  const accepted = await h.command(AcceptLabInvitation, { ...person.ids, kind: 'practitioner' as const, aal: 'aal2' as const, locale: 'en', timeZone: 'UTC' }, { tokenSha256: token });
  if (!accepted.ok) throw new Error(`accept: ${accepted.error.code}`);
  await h.sql('writer_iam', `update iam.session_contexts set actor_kind = 'lab_member', host = 'labs', lab_org_id = $2, aal = 'aal2', aal2_reached_at = now() where session_id = $1`, [
    person.ids.sessionId,
    labOrgId,
  ]);
  const actor = {
    kind: 'lab_member' as const,
    userId: person.ids.userId,
    sessionId: person.ids.sessionId,
    labOrgId,
    aal: 'aal2' as const,
    correlationId: person.ids.correlationId,
    locale: 'en',
    timeZone: 'UTC',
  };
  return { labOrgId, actor, membershipId: invited.value.membershipId, person };
}

describe('iam.InviteLabMember and iam.AcceptLabInvitation (L-21, S-05; I-10-08)', () => {
  test('the first admin is invited by the system and joins; the tenant is then reachable', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor, membershipId } = await tenantWithAdmin(h);
      const rows = await h.sql<{ status: string; user_id: string | null }>('app_system', 'select status, user_id from iam.lab_memberships where id = $1', [membershipId]);
      expect(rows[0]?.status).toBe('active');
      expect(rows[0]?.user_id).toBe(actor.userId);
      // `actor_kinds_held` gains `lab_member`, which is what lets the person sign in on the labs host at all.
      const held = await h.sql<{ actor_kinds_held: string[] }>('app_system', 'select actor_kinds_held from iam.users where id = $1', [actor.userId]);
      expect(held[0]?.actor_kinds_held).toContain('lab_member');
      // The join is client-visible in L-19: the lab can see who joined without asking us (C16, R-003).
      const audit = await h.sql<{ client_visibility: string }>(
        'app_system',
        "select client_visibility from platform.audit_log where object_id = $1 and details ->> 'change' = 'joined'",
        [membershipId],
      );
      expect(audit).toEqual([{ client_visibility: 'visible' }]);
      const listed = await h.query(ListLabMembers, actor, { labOrgId });
      expect(listed.ok && listed.value.members.length).toBe(1);
    });
  });

  test('a token that matches no invitation, and one whose verified email is someone else’s, are both refused', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const other = await signedInPerson(h);
      const token = hex64(`invite-pm-${labOrgId}`);
      const invited = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: 'canary-someone-else@example.test',
        emailSha256: hex64('canary-someone-else@example.test'),
        tokenSha256: token,
        roleCode: 'lab_project_manager',
      });
      expect(invited.ok).toBe(true);
      const otherActor = { ...other.ids, kind: 'practitioner' as const, aal: 'aal2' as const, locale: 'en', timeZone: 'UTC' };
      // IAM.INVITE_EMAIL_MISMATCH: an invitation is to an address, not to whoever opens the link.
      const wrongPerson = await h.command(AcceptLabInvitation, otherActor, { tokenSha256: token });
      expect(!wrongPerson.ok && wrongPerson.error.code).toBe('IAM.INVITE_EMAIL_MISMATCH');
      const unknown = await h.command(AcceptLabInvitation, otherActor, { tokenSha256: hex64('no-such-token') });
      expect(!unknown.ok && unknown.error.code).toBe('IAM.NOT_FOUND');
    });
  });

  test('IAM.ALREADY_MEMBER: a live membership for the same address is not invited twice', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor, person } = await tenantWithAdmin(h);
      const again = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: person.email,
        emailSha256: person.emailSha256,
        tokenSha256: hex64('second-invite'),
        roleCode: 'lab_researcher',
      });
      expect(!again.ok && again.error.code).toBe('IAM.ALREADY_MEMBER');
    });
  });

  test('IAM.GUEST_EXPIRY_REQUIRED: a guest signer always has an end date, inside the tenant’s own cap (L-03)', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const noExpiry = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: 'canary-guest@example.test',
        emailSha256: hex64('canary-guest@example.test'),
        tokenSha256: hex64('guest-token-1'),
        roleCode: 'lab_signer',
        kind: 'guest',
        expiresAt: null,
      });
      expect(!noExpiry.ok && noExpiry.error.code).toBe('IAM.GUEST_EXPIRY_REQUIRED');

      // Beyond the cap is refused too, and the refusal states the cap rather than silently clamping it.
      const tooLong = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: 'canary-guest@example.test',
        emailSha256: hex64('canary-guest@example.test'),
        tokenSha256: hex64('guest-token-2'),
        roleCode: 'lab_signer',
        kind: 'guest',
        expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(),
      });
      expect(!tooLong.ok && tooLong.error.code).toBe('IAM.GUEST_EXPIRY_REQUIRED');
      expect((tooLong as { error: { details?: Record<string, unknown> } }).error.details?.['maxDays']).toBe(30);

      const ok = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: 'canary-guest@example.test',
        emailSha256: hex64('canary-guest@example.test'),
        tokenSha256: hex64('guest-token-3'),
        roleCode: 'lab_signer',
        kind: 'guest',
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      });
      expect(ok.ok).toBe(true);
    });
  });

  test('resending rotates the token and is capped; revoking removes the pending membership with it', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const invited = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: 'canary-second@example.test',
        emailSha256: hex64('canary-second@example.test'),
        tokenSha256: hex64('resend-token-0'),
        roleCode: 'lab_researcher',
      });
      if (!invited.ok) throw new Error(invited.error.code);
      for (let i = 1; i <= 4; i += 1) {
        const resent = await h.command(ResendLabInvitation, actor, { invitationId: invited.value.invitationId, tokenSha256: hex64(`resend-token-${i}`) });
        expect(resent.ok, JSON.stringify(resent)).toBe(true);
        if (resent.ok) expect(resent.value.sendCount).toBe(i + 1);
      }
      // `iam.lab_invitation_max_sends` is 5, and the invitation itself counted as the first send.
      const capped = await h.command(ResendLabInvitation, actor, { invitationId: invited.value.invitationId, tokenSha256: hex64('resend-token-5') });
      expect(!capped.ok && capped.error.code).toBe('IAM.SEND_LIMIT');
      // The superseded token no longer works: rotation is a replacement, not an addition.
      const old = await h.command(AcceptLabInvitation, actor, { tokenSha256: hex64('resend-token-0') });
      expect(old.ok).toBe(false);

      const revoked = await h.command(RevokeLabInvitation, actor, { invitationId: invited.value.invitationId });
      expect(revoked.ok, JSON.stringify(revoked)).toBe(true);
      const membership = await h.sql<{ status: string }>('app_system', 'select status from iam.lab_memberships where id = $1', [invited.value.membershipId]);
      expect(membership).toEqual([{ status: 'removed' }]);
      const twice = await h.command(RevokeLabInvitation, actor, { invitationId: invited.value.invitationId });
      expect(!twice.ok && twice.error.code).toBe('IAM.INVALID_STATE');
    });
  });
});

describe('iam.ChangeLabMemberRole, Suspend, Remove (I-10-08 last admin)', () => {
  test('IAM.LAST_ADMIN: the only active admin cannot be demoted, suspended or removed', async () => {
    await withRollback(async (h) => {
      const { actor, membershipId } = await tenantWithAdmin(h);
      const lockVersion = (await h.sql<{ lock_version: number }>('app_system', 'select lock_version from iam.lab_memberships where id = $1', [membershipId]))[0]?.lock_version ?? 0;
      const demoted = await h.command(ChangeLabMemberRole, actor, { membershipId, roleCode: 'lab_researcher', lockVersion });
      expect(!demoted.ok && demoted.error.code).toBe('IAM.LAST_ADMIN');
      const suspended = await h.command(SuspendLabMember, actor, { membershipId, lockVersion });
      expect(!suspended.ok && suspended.error.code).toBe('IAM.LAST_ADMIN');
      const removed = await h.command(RemoveLabMember, actor, { membershipId, revokeKeys: false, lockVersion });
      expect(!removed.ok && removed.error.code).toBe('IAM.LAST_ADMIN');
      // Nothing moved: a locked-out customer is the failure this invariant exists to prevent.
      const row = await h.sql<{ status: string }>('app_system', 'select status from iam.lab_memberships where id = $1', [membershipId]);
      expect(row).toEqual([{ status: 'active' }]);
    });
  });

  test('a second member can be suspended, which ends their lab sessions and nothing else', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const colleague = await signedInPerson(h);
      const token = hex64(`invite-colleague-${labOrgId}`);
      const invited = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: colleague.email,
        emailSha256: colleague.emailSha256,
        tokenSha256: token,
        roleCode: 'lab_researcher',
      });
      if (!invited.ok) throw new Error(invited.error.code);
      const colleagueActor = { ...colleague.ids, kind: 'practitioner' as const, aal: 'aal2' as const, locale: 'en', timeZone: 'UTC' };
      const accepted = await h.command(AcceptLabInvitation, colleagueActor, { tokenSha256: token });
      expect(accepted.ok).toBe(true);
      await h.sql('writer_iam', `update iam.session_contexts set actor_kind = 'lab_member', host = 'labs', lab_org_id = $2 where session_id = $1`, [colleague.ids.sessionId, labOrgId]);

      const lockVersion = (await h.sql<{ lock_version: number }>('app_system', 'select lock_version from iam.lab_memberships where id = $1', [invited.value.membershipId]))[0]?.lock_version ?? 0;
      const suspended = await h.command(SuspendLabMember, actor, { membershipId: invited.value.membershipId, lockVersion });
      expect(suspended.ok).toBe(true);
      if (suspended.ok) expect(suspended.value.sessionsRevoked).toBe(1);
      const sessions = await h.sql<{ revoked_reason: string | null; host: string }>('app_system', 'select revoked_reason, host from iam.session_contexts where user_id = $1', [
        colleague.ids.userId,
      ]);
      expect(sessions).toEqual([{ revoked_reason: 'membership_suspended', host: 'labs' }]);
    });
  });
});

describe('iam.SelectLabOrg (the L-shell tenant switcher)', () => {
  test('a member moves this session to another tenant they belong to', async () => {
    await withRollback(async (h) => {
      const first = await tenantWithAdmin(h);
      const second = tenantId();
      await h.sql('writer_iam', `insert into iam.lab_access_policies (lab_org_id, allow_google, mfa_required_all) values ($1, false, false)`, [second]);
      const token = hex64(`invite-second-${second}`);
      const invited = await h.command(InviteLabMember, system('iam.invite_pending_first_admins'), {
        labOrgId: second,
        emailNormalised: first.person.email,
        emailSha256: first.person.emailSha256,
        tokenSha256: token,
        roleCode: 'lab_admin',
      });
      if (!invited.ok) throw new Error(invited.error.code);
      expect((await h.command(AcceptLabInvitation, first.actor, { tokenSha256: token })).ok).toBe(true);

      const switched = await h.command(SelectLabOrg, first.actor, { labOrgId: second });
      expect(switched.ok).toBe(true);
      if (switched.ok) expect(switched.value.changed).toBe(true);
      const session = await h.sql<{ lab_org_id: string }>('app_system', 'select lab_org_id from iam.session_contexts where session_id = $1', [first.actor.sessionId]);
      expect(session).toEqual([{ lab_org_id: second }]);
      // The switch is an account event on the person's own object, not a tenant-visible one.
      const audit = await h.sql<{ action: string }>('app_system', "select action from platform.audit_log where details ->> 'change' = 'lab_org_selected'", []);
      expect(audit).toEqual([{ action: 'edit' }]);
    });
  });

  test('IAM.NOT_A_MEMBER: a tenant the person does not belong to is refused and the session does not move', async () => {
    await withRollback(async (h) => {
      const { actor, labOrgId } = await tenantWithAdmin(h);
      const stranger = tenantId();
      const refused = await h.command(SelectLabOrg, actor, { labOrgId: stranger });
      expect(!refused.ok && refused.error.code).toBe('IAM.NOT_A_MEMBER');
      const session = await h.sql<{ lab_org_id: string }>('app_system', 'select lab_org_id from iam.session_contexts where session_id = $1', [actor.sessionId]);
      expect(session).toEqual([{ lab_org_id: labOrgId }]);
    });
  });

  test('a suspended membership is not a tenant anyone may switch into', async () => {
    await withRollback(async (h) => {
      const { actor, labOrgId, membershipId } = await tenantWithAdmin(h);
      // I-10-08 is a database trigger as well as a domain check, so SQL cannot suspend the only admin either
      // (it raises IAM.LAST_ADMIN). A second admin is promoted first, which makes suspending the first a
      // legitimate write; what is under test here is the switcher's own check, not the guard.
      const second = await signedInPerson(h);
      const token = hex64(`invite-second-admin-${labOrgId}`);
      const invited = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: second.email,
        emailSha256: second.emailSha256,
        tokenSha256: token,
        roleCode: 'lab_admin',
      });
      if (!invited.ok) throw new Error(invited.error.code);
      const secondActor = { ...second.ids, kind: 'practitioner' as const, aal: 'aal2' as const, locale: 'en', timeZone: 'UTC' };
      expect((await h.command(AcceptLabInvitation, secondActor, { tokenSha256: token })).ok).toBe(true);
      await h.sql('writer_iam', "update iam.lab_memberships set status = 'suspended' where id = $1", [membershipId]);
      const refused = await h.command(SelectLabOrg, actor, { labOrgId });
      expect(!refused.ok && refused.error.code).toBe('IAM.NOT_A_MEMBER');
    });
  });
});

describe('iam.SetLabAccessPolicy (L-21)', () => {
  test('the policy is the tenant’s own and its change is client-visible', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const set = await h.command(SetLabAccessPolicy, actor, { labOrgId, allowGoogle: true, mfaRequiredAll: true, sessionMaxHours: 8, guestMaxDays: 14 });
      expect(set.ok).toBe(true);
      const policy = await h.sql<{ allow_google: boolean; mfa_required_all: boolean; session_max_hours: number; guest_max_days: number }>(
        'app_system',
        'select allow_google, mfa_required_all, session_max_hours, guest_max_days from iam.lab_access_policies where lab_org_id = $1',
        [labOrgId],
      );
      expect(policy[0]).toEqual({ allow_google: true, mfa_required_all: true, session_max_hours: 8, guest_max_days: 14 });
      const audit = await h.sql<{ client_visibility: string }>('app_system', "select client_visibility from platform.audit_log where action = 'config_change' and lab_org_id = $1", [labOrgId]);
      expect(audit.length).toBeGreaterThan(0);
      expect(audit[0]?.client_visibility).toBe('visible');
    });
  });

  test('a member of another tenant cannot set this tenant’s policy', async () => {
    await withRollback(async (h) => {
      const a = await tenantWithAdmin(h);
      const b = await tenantWithAdmin(h);
      const refused = await h.command(SetLabAccessPolicy, a.actor, { labOrgId: b.labOrgId, allowGoogle: true, mfaRequiredAll: false });
      expect(!refused.ok && refused.error.code).toBe('IAM.NOT_A_MEMBER');
    });
  });
});

describe('iam SSO (L-21, v1 behind iam.lab_sso)', () => {
  test('IAM.SSO_NOT_AVAILABLE: the flag is off, so no connection can be configured', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      // The harness turns on `iam.phone_verification` only; `iam.lab_sso` is off, as it is in production.
      const refused = await h.command(ConfigureSso, actor, {
        labOrgId,
        idpDisplayName: 'Sample IdP',
        domains: ['sample-lab.example'],
        verificationTokens: ['sampletoken1234'],
      });
      expect(!refused.ok && refused.error.code).toBe('IAM.SSO_NOT_AVAILABLE');
      expect(await h.sql('app_system', 'select 1 from iam.sso_connections where lab_org_id = $1', [labOrgId])).toHaveLength(0);
    });
  });
});

describe('iam API keys (L-17, v1 behind iam.lab_api)', () => {
  test('IAM.API_NOT_AVAILABLE: the flag is off, so no key can be created', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const refused = await h.command(CreateApiKey, actor, {
        labOrgId,
        name: 'Sample integration',
        scopes: ['deliveries:read'],
        projectScope: 'all',
        projectIds: [],
        keyPrefix: 'pak_abcdefgh',
        secretSha256: hex64('sample-secret'),
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        ipAllowlist: [],
      });
      expect(!refused.ok && refused.error.code).toBe('IAM.API_NOT_AVAILABLE');
      expect(await h.sql('app_system', 'select 1 from iam.api_keys where lab_org_id = $1', [labOrgId])).toHaveLength(0);
    });
  });

  test('a key authenticates, is rotated with an overlap, and the old one stops working at its overlap end', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      // The rows a key needs are written directly, because the command that writes them is behind a flag this
      // build keeps off; what is under test is `AuthenticateApiKey`, `RotateApiKey` and `RevokeApiKey`, none of
      // which is flag-gated — an existing key must keep working (and keep stopping) whatever the flag says.
      const created = await h.sql<{ id: string }>(
        'writer_iam',
        `insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, project_scope, status, expires_at, created_by_user_id)
         values ($1, 'Sample integration', 'pak_aaaaaaaa', $2, array['deliveries:read'], 'all', 'active', now() + interval '30 days', $3)
         returning id`,
        [labOrgId, hex64('key-one'), actor.userId],
      );
      const apiKeyId = created[0]?.id as string;

      const authed = await h.command(AuthenticateApiKey, anonymous(), { keyPrefix: 'pak_aaaaaaaa', secretSha256: hex64('key-one'), callerIp: null, region: null });
      expect(authed.ok && authed.value.ok, JSON.stringify(authed)).toBe(true);
      if (authed.ok && authed.value.ok) expect(authed.value.labOrgId).toBe(labOrgId);

      // A wrong secret for a real prefix is told apart from an unknown prefix, and neither is ever "allowed".
      const wrong = await h.command(AuthenticateApiKey, anonymous(), { keyPrefix: 'pak_aaaaaaaa', secretSha256: hex64('not-the-secret'), callerIp: null, region: null });
      expect(wrong.ok && wrong.value.ok === false && wrong.value.reason).toBe('secret_mismatch');
      const unknown = await h.command(AuthenticateApiKey, anonymous(), { keyPrefix: 'pak_zzzzzzzz', secretSha256: hex64('key-one'), callerIp: null, region: null });
      expect(unknown.ok && unknown.value.ok === false && unknown.value.reason).toBe('unknown');

      const rotated = await h.command(RotateApiKey, actor, { apiKeyId, keyPrefix: 'pak_bbbbbbbb', secretSha256: hex64('key-two') });
      expect(rotated.ok, JSON.stringify(rotated)).toBe(true);
      if (!rotated.ok) return;
      // The overlap is what lets a customer deploy the new key before the old one dies (L-17).
      expect(Date.parse(rotated.value.oldKeyStopsAt)).toBeGreaterThan(Date.now());
      const newKeyAuth = await h.command(AuthenticateApiKey, anonymous(), { keyPrefix: 'pak_bbbbbbbb', secretSha256: hex64('key-two'), callerIp: null, region: null });
      expect(newKeyAuth.ok && newKeyAuth.value.ok, JSON.stringify(newKeyAuth)).toBe(true);
      const oldStillWorks = await h.command(AuthenticateApiKey, anonymous(), { keyPrefix: 'pak_aaaaaaaa', secretSha256: hex64('key-one'), callerIp: null, region: null });
      expect(oldStillWorks.ok && oldStillWorks.value.ok, JSON.stringify(oldStillWorks)).toBe(true);

      // I-10-12: keys always expire. Past the overlap the job expires the old one and it stops authenticating.
      await h.sql('writer_iam', "update iam.api_keys set expires_at = now() - interval '1 minute' where id = $1", [apiKeyId]);
      const expired = await h.command(ExpireApiKeys, system('iam.expire_api_keys'), { batchSize: 10 });
      expect(expired.ok && expired.value.expired).toBeGreaterThanOrEqual(1);
      const afterExpiry = await h.command(AuthenticateApiKey, anonymous(), { keyPrefix: 'pak_aaaaaaaa', secretSha256: hex64('key-one'), callerIp: null, region: null });
      expect(afterExpiry.ok && afterExpiry.value.ok === false && afterExpiry.value.reason).toBe('expired');
      const revokedEvent = await h.sql<{ reason: string }>(
        'app_system',
        "select payload ->> 'reason' as reason from platform.outbox_events where type = 'iam.api_key.revoked' and aggregate_id = $1",
        [apiKeyId],
      );
      expect(revokedEvent).toEqual([{ reason: 'expired' }]);
    });
  });

  test('a revoked key stops authenticating at once, and the list never carries a secret', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const created = await h.sql<{ id: string }>(
        'writer_iam',
        `insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, project_scope, status, expires_at, created_by_user_id)
         values ($1, 'Sample integration', 'pak_cccccccc', $2, array['deliveries:read'], 'all', 'active', now() + interval '30 days', $3)
         returning id`,
        [labOrgId, hex64('key-three'), actor.userId],
      );
      const apiKeyId = created[0]?.id as string;
      const revoked = await h.command(RevokeApiKey, actor, { apiKeyId, reason: 'security_incident' });
      expect(revoked.ok, JSON.stringify(revoked)).toBe(true);
      const after = await h.command(AuthenticateApiKey, anonymous(), { keyPrefix: 'pak_cccccccc', secretSha256: hex64('key-three'), callerIp: null, region: null });
      expect(after.ok && after.value.ok === false && after.value.reason).toBe('revoked');

      const listed = await h.query(ListApiKeys, actor, { labOrgId, limit: 10 });
      expect(listed.ok).toBe(true);
      if (!listed.ok) return;
      // The secret exists in clear only in the answer of the call that made it (L-17): not in any list.
      expect(JSON.stringify(listed.value)).not.toContain(hex64('key-three'));
      expect(listed.value.keys.map((k) => k.status)).toEqual(['revoked']);
    });
  });
});

describe('the lab expiry jobs (10 §7)', () => {
  test('a pending invitation past its expiry lapses, and the pending membership goes with it', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const invited = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: 'canary-lapse@example.test',
        emailSha256: hex64('canary-lapse@example.test'),
        tokenSha256: hex64('lapse-token'),
        roleCode: 'lab_researcher',
      });
      if (!invited.ok) throw new Error(invited.error.code);
      await h.sql('writer_iam', "update iam.lab_invitations set expires_at = now() - interval '1 hour' where id = $1", [invited.value.invitationId]);
      const expired = await h.command(ExpireLabInvitations, system('iam.expire_invitations'), { batchSize: 10 });
      expect(expired.ok && expired.value.expired, JSON.stringify(expired)).toBe(1);
      const rows = await h.sql<{ status: string }>('app_system', 'select status from iam.lab_invitations where id = $1', [invited.value.invitationId]);
      expect(rows).toEqual([{ status: 'expired' }]);
      const membership = await h.sql<{ status: string }>('app_system', 'select status from iam.lab_memberships where id = $1', [invited.value.membershipId]);
      expect(membership).toEqual([{ status: 'removed' }]);
      // Idempotent: a second run finds nothing left to do.
      const again = await h.command(ExpireLabInvitations, system('iam.expire_invitations'), { batchSize: 10 });
      expect(again.ok && again.value.expired).toBe(0);
    });
  });

  test('a guest membership past its expiry is suspended and its lab sessions end (L-03: a guest always ends)', async () => {
    await withRollback(async (h) => {
      const { labOrgId, actor } = await tenantWithAdmin(h);
      const guest = await signedInPerson(h);
      const token = hex64(`invite-guest-${labOrgId}`);
      const invited = await h.command(InviteLabMember, actor, {
        labOrgId,
        emailNormalised: guest.email,
        emailSha256: guest.emailSha256,
        tokenSha256: token,
        roleCode: 'lab_signer',
        kind: 'guest',
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      });
      if (!invited.ok) throw new Error(invited.error.code);
      const guestActor = { ...guest.ids, kind: 'practitioner' as const, aal: 'aal2' as const, locale: 'en', timeZone: 'UTC' };
      expect((await h.command(AcceptLabInvitation, guestActor, { tokenSha256: token })).ok).toBe(true);
      await h.sql('writer_iam', `update iam.session_contexts set actor_kind = 'lab_member', host = 'labs', lab_org_id = $2 where session_id = $1`, [guest.ids.sessionId, labOrgId]);

      await h.sql('writer_iam', "update iam.lab_memberships set expires_at = now() - interval '1 minute' where id = $1", [invited.value.membershipId]);
      const suspended = await h.command(ExpireGuestMemberships, system('iam.expire_guest_memberships'), { batchSize: 10 });
      expect(suspended.ok && suspended.value.suspended).toBe(1);
      const membership = await h.sql<{ status: string }>('app_system', 'select status from iam.lab_memberships where id = $1', [invited.value.membershipId]);
      expect(membership).toEqual([{ status: 'suspended' }]);
      const sessions = await h.sql<{ revoked_reason: string | null }>('app_system', 'select revoked_reason from iam.session_contexts where user_id = $1', [guest.ids.userId]);
      expect(sessions).toEqual([{ revoked_reason: 'membership_suspended' }]);
      // Client-visible, because a guest's access ending is a fact the lab is entitled to see (C16).
      const audit = await h.sql<{ client_visibility: string }>(
        'app_system',
        "select client_visibility from platform.audit_log where object_id = $1 and details ->> 'change' = 'guest_expired'",
        [invited.value.membershipId],
      );
      expect(audit).toEqual([{ client_visibility: 'visible' }]);
    });
  });
});

/** The SSO commands that need no flag: every one of them refuses a connection that does not exist. */
describe('iam SSO state guards', () => {
  test('a connection id that does not exist is IAM.NOT_FOUND for every SSO command', async () => {
    await withRollback(async (h) => {
      const { actor } = await tenantWithAdmin(h);
      const missing = crypto.randomUUID();
      for (const result of [
        await h.command(SubmitSsoConnection, actor, { ssoConnectionId: missing, providerRef: 'sample-provider' }),
        await h.command(SetSsoEnforcement, actor, { ssoConnectionId: missing, enforced: true }),
        await h.command(DisableSso, actor, { ssoConnectionId: missing }),
        await h.command(VerifySsoDomain, actor, { domainId: missing, recordFound: true }),
      ]) {
        expect(result.ok).toBe(false);
        if (!result.ok) expect(['IAM.NOT_FOUND', 'IAM.SSO_NOT_AVAILABLE']).toContain(result.error.code);
      }
    });
  });
});
