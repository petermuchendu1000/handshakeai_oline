/**
 * Contact points against real Postgres (L5; 10 §3.2, §4.9; E-09, E-50). Test IDs are the document's:
 * `iam.phone_not_auth_factor`, `iam.signup_collects_email_only`, `iam.secrets_never_persisted_in_clear`.
 */
import { systemActor } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import {
  AddContactPoint,
  CompleteSignIn,
  CountContactCodeAttempt,
  ListContactPoints,
  MarkContactPointBouncing,
  RemoveContactPoint,
  VerifyContactPoint,
} from '../../src/registry';
import { anonymous, closeDb, fixtureIds, hex64, withRollback, type Harness } from './fixtures';

afterAll(closeDb);

const PHONE = '+447700900123';

async function signedIn(h: Harness) {
  const ids = fixtureIds();
  const email = `canary-${ids.userId.slice(0, 8)}@example.test`;
  const result = await h.command(CompleteSignIn, anonymous(), {
    host: 'app',
    userId: ids.userId,
    sessionId: ids.sessionId,
    aal: 'aal1',
    authMethod: 'email_code',
    emailNormalised: email,
    emailSha256: hex64(email),
    attemptId: null,
    deviceLabel: null,
    deviceSha256: null,
  });
  if (!result.ok) throw new Error(result.error.code);
  return {
    ids,
    email,
    actor: { kind: 'practitioner' as const, userId: ids.userId, sessionId: ids.sessionId, correlationId: ids.correlationId, locale: 'en', timeZone: 'UTC' },
  };
}

const addPhone = (h: Harness, actor: Parameters<Harness['command']>[1], code: string) =>
  h.command(AddContactPoint, actor, {
    kind: 'phone',
    valueNormalised: PHONE,
    valueSha256: hex64(PHONE),
    codeSha256: hex64(code),
    phoneChannel: 'sms',
    consentSecurityMessages: true,
    consentAlerts: false,
  });

describe('iam.AddContactPoint and iam.VerifyContactPoint (E-09)', () => {
  test('iam.signup_collects_email_only: signing up creates one verified email and no phone', async () => {
    await withRollback(async (h) => {
      const { ids, email } = await signedIn(h);
      const rows = await h.sql<{ kind: string; status: string; is_primary: boolean }>(
        'app_system',
        'select kind, status, is_primary from iam.contact_points where user_id = $1',
        [ids.userId],
      );
      expect(rows).toEqual([{ kind: 'email', status: 'verified', is_primary: true }]);
      expect(email).toContain('@');
    });
  });

  test('iam.phone_not_auth_factor: verifying a phone adds no factor and changes no assurance level', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      const added = await addPhone(h, actor, '123456');
      expect(added.ok).toBe(true);
      if (!added.ok) return;

      const verified = await h.command(VerifyContactPoint, actor, { contactPointId: added.value.contactPointId, codeSha256: hex64('123456') });
      expect(verified.ok).toBe(true);

      // The contact point is verified …
      const point = await h.sql<{ status: string; verified_via: string; phone_channel: string }>(
        'app_system',
        "select status, verified_via, phone_channel from iam.contact_points where id = $1",
        [added.value.contactPointId],
      );
      expect(point).toEqual([{ status: 'verified', verified_via: 'sms_code', phone_channel: 'sms' }]);

      // … and nothing about authentication moved: no factor, no aal change, no mfa_enrolled_at.
      const user = await h.sql<{ mfa_enrolled_at: Date | null }>('app_system', 'select mfa_enrolled_at from iam.users where id = $1', [ids.userId]);
      expect(user).toEqual([{ mfa_enrolled_at: null }]);
      const session = await h.sql<{ aal: string; auth_method: string }>('app_system', 'select aal, auth_method from iam.session_contexts where session_id = $1', [ids.sessionId]);
      expect(session).toEqual([{ aal: 'aal1', auth_method: 'email_code' }]);
      expect(await h.sql('app_system', 'select 1 from iam.mfa_recovery_codes where user_id = $1', [ids.userId])).toHaveLength(0);
      // No authentication method in the whole schema accepts a phone: `auth_method` has no phone value.
      const methods = await h.sql<{ definition: string }>(
        'app_system',
        "select pg_get_constraintdef(oid) as definition from pg_constraint where conname = 'ck_session_contexts__auth_method'",
      );
      expect(methods[0]?.definition).not.toContain('phone');
    });
  });

  test('iam.secrets_never_persisted_in_clear: only the keyed hash of the code is stored', async () => {
    await withRollback(async (h) => {
      const { actor } = await signedIn(h);
      const added = await addPhone(h, actor, '654321');
      if (!added.ok) throw new Error(added.error.code);
      const rows = await h.sql<{ code_sha256: string }>('app_system', 'select code_sha256 from iam.contact_point_challenges where id = $1', [added.value.challengeId]);
      expect(rows[0]?.code_sha256).toBe(hex64('654321'));
      expect(rows[0]?.code_sha256).not.toContain('654321');
    });
  });

  test('a wrong code is refused and counted; the limit then locks the code', async () => {
    await withRollback(async (h) => {
      const { actor } = await signedIn(h);
      const added = await addPhone(h, actor, '111111');
      if (!added.ok) throw new Error(added.error.code);
      const wrong = await h.command(VerifyContactPoint, actor, { contactPointId: added.value.contactPointId, codeSha256: hex64('999999') });
      expect(!wrong.ok && wrong.error.code).toBe('IAM.CODE_INVALID');
      // A refused command rolls its own transaction back (37 §2), so the attempt is counted separately.
      expect((await h.command(CountContactCodeAttempt, actor, { contactPointId: added.value.contactPointId })).ok).toBe(true);
      const rows = await h.sql<{ attempt_count: number }>('app_system', 'select attempt_count from iam.contact_point_challenges where id = $1', [added.value.challengeId]);
      expect(rows).toEqual([{ attempt_count: 1 }]);

      await h.sql('writer_iam', 'update iam.contact_point_challenges set attempt_count = 5 where id = $1', [added.value.challengeId]);
      const locked = await h.command(VerifyContactPoint, actor, { contactPointId: added.value.contactPointId, codeSha256: hex64('111111') });
      expect(!locked.ok && locked.error.code).toBe('IAM.RATE_LIMITED');
    });
  });

  test('an expired code is told apart from a wrong one (S-03 copy depends on it)', async () => {
    await withRollback(async (h) => {
      const { actor } = await signedIn(h);
      const added = await addPhone(h, actor, '222222');
      if (!added.ok) throw new Error(added.error.code);
      await h.sql('writer_iam', "update iam.contact_point_challenges set expires_at = now() - interval '1 minute' where id = $1", [added.value.challengeId]);
      const result = await h.command(VerifyContactPoint, actor, { contactPointId: added.value.contactPointId, codeSha256: hex64('222222') });
      expect(!result.ok && result.error.code).toBe('IAM.CODE_EXPIRED');
    });
  });

  test('IAM.CONTACT_POINT_IN_USE: a number already verified elsewhere routes to a person, never a merge', async () => {
    await withRollback(async (h) => {
      const first = await signedIn(h);
      const added = await addPhone(h, first.actor, '333333');
      if (!added.ok) throw new Error(added.error.code);
      expect((await h.command(VerifyContactPoint, first.actor, { contactPointId: added.value.contactPointId, codeSha256: hex64('333333') })).ok).toBe(true);

      const second = await signedIn(h);
      const blocked = await addPhone(h, second.actor, '444444');
      expect(!blocked.ok && blocked.error.code).toBe('IAM.CONTACT_POINT_IN_USE');
    });
  });
});

describe('iam.RemoveContactPoint (E-50)', () => {
  test('IAM.LAST_EMAIL: a person always keeps one verified email', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      const points = await h.sql<{ id: string }>('app_system', "select id from iam.contact_points where user_id = $1 and kind = 'email'", [ids.userId]);
      const result = await h.command(RemoveContactPoint, actor, { contactPointId: points[0]?.id as string });
      expect(!result.ok && result.error.code).toBe('IAM.LAST_EMAIL');
    });
  });

  test('a verified phone can be removed, and the email stays', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedIn(h);
      const added = await addPhone(h, actor, '555555');
      if (!added.ok) throw new Error(added.error.code);
      expect((await h.command(VerifyContactPoint, actor, { contactPointId: added.value.contactPointId, codeSha256: hex64('555555') })).ok).toBe(true);
      expect((await h.command(RemoveContactPoint, actor, { contactPointId: added.value.contactPointId })).ok).toBe(true);
      const rows = await h.sql<{ kind: string; status: string }>('app_system', 'select kind, status from iam.contact_points where user_id = $1 order by kind', [ids.userId]);
      expect(rows).toEqual([
        { kind: 'email', status: 'verified' },
        { kind: 'phone', status: 'removed' },
      ]);
    });
  });
});

describe('iam.MarkContactPointBouncing (35 R-049)', () => {
  test('a bounce reported by address hash marks the point, and E-50 can see it; it is idempotent', async () => {
    await withRollback(async (h) => {
      const { ids, email } = await signedIn(h);
      const system = systemActor('iam.on_message_bounced', ids.correlationId);
      const first = await h.command(MarkContactPointBouncing, system, { addressSha256: hex64(email), kind: 'email' });
      expect(first.ok && first.value.marked).toBe(true);
      const second = await h.command(MarkContactPointBouncing, system, { addressSha256: hex64(email), kind: 'email' });
      expect(second.ok && second.value.marked).toBe(false);
      const rows = await h.sql<{ is_bouncing: boolean; bouncing_since: Date | null }>('app_system', 'select is_bouncing, bouncing_since from iam.contact_points where user_id = $1', [ids.userId]);
      expect(rows[0]?.is_bouncing).toBe(true);
      expect(rows[0]?.bouncing_since).not.toBeNull();
    });
  });
});

describe('iam.ListContactPoints (E-09, E-50)', () => {
  test('values are masked and the phone step says honestly whether it is available', async () => {
    await withRollback(async (h) => {
      const { actor, email } = await signedIn(h);
      const result = await h.query(ListContactPoints, actor, {});
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.points).toHaveLength(1);
      expect(result.value.points[0]?.valueMasked).not.toBe(email);
      expect(result.value.points[0]?.valueMasked).toContain('@');
      // The harness sets the flag on, so the page may offer the step; with the flag off E-09 says so instead.
      expect(result.value.phoneVerificationAvailable).toBe(true);
    });
  });
});
