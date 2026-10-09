/**
 * Sign-in commands against real Postgres (L5, 33 §7.6). Every test runs in a rolled-back transaction.
 * Test IDs are the 10 §1.3 / §10.1 names (ADR-0027); `(app side)` marks the app half of a control whose database
 * half is pgTAP.
 */
import { formatTypedId } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import { CompleteSignIn, GetActorContext, ListSessions, RequestSignIn, RevokeSession } from '../../src/registry';
import { completeSignInInput } from '../../src/commands/complete-sign-in';
import { anonymous, closeDb, fixtureIds, hex64, withRollback, type Harness } from './harness';

afterAll(closeDb);

function requestInput(email: string, overrides: Partial<Parameters<typeof RequestSignIn.input.parse>[0]> = {}) {
  return {
    host: 'app' as const,
    emailSha256: hex64(`email:${email}`),
    emailMasked: `${email[0]}••••@example.test`,
    ipSha256: hex64(`ip:${email}`),
    browserNonceSha256: hex64(`nonce:${email}`),
    nextPath: null,
    botCheck: 'unavailable' as const,
    ...overrides,
  };
}

async function completeFirstSignIn(h: Harness, host: 'app' | 'labs' | 'ops' = 'app', device: string | null = 'device-1') {
  const ids = fixtureIds();
  const email = `canary-${ids.userId.slice(0, 8)}@example.test`;
  const result = await h.command(CompleteSignIn, anonymous(ids.correlationId), {
    host,
    userId: ids.userId,
    sessionId: ids.sessionId,
    aal: 'aal1',
    authMethod: 'email_code',
    emailNormalised: email,
    emailSha256: hex64(`email:${email}`),
    attemptId: null,
    deviceLabel: 'Firefox on macOS',
    deviceSha256: device ? hex64(device) : null,
  });
  return { ids, email, result };
}

describe('iam.RequestSignIn', () => {
  test('iam.sign_in_enumeration_safe: identical outcome for a known and an unknown address', async () => {
    await withRollback(async (h) => {
      const known = await completeFirstSignIn(h);
      expect(known.result.ok).toBe(true);
      const forKnown = await h.command(RequestSignIn, anonymous(), requestInput(known.email));
      const forUnknown = await h.command(RequestSignIn, anonymous(), requestInput('nobody-here@example.test'));
      expect(forKnown.ok && forUnknown.ok).toBe(true);
      if (!forKnown.ok || !forUnknown.ok) return;
      // Same keys, same shape, same lifetime: nothing in the response depends on the account existing.
      expect(Object.keys(forKnown.value).sort()).toEqual(Object.keys(forUnknown.value).sort());
      expect(Date.parse(forKnown.value.expiresAt) - Date.parse(forUnknown.value.expiresAt)).toBeLessThan(5_000);
    });
  });

  test('iam.user_created_only_after_verification: requesting a link creates no user', async () => {
    await withRollback(async (h) => {
      const before = await h.sql<{ n: string }>('app_system', 'select count(*)::text as n from iam.users');
      const result = await h.command(RequestSignIn, anonymous(), requestInput('new-person@example.test'));
      expect(result.ok).toBe(true);
      const after = await h.sql<{ n: string }>('app_system', 'select count(*)::text as n from iam.users');
      expect(after[0]?.n).toBe(before[0]?.n);
      const attempts = await h.sql<{ email_masked: string }>('app_system', 'select email_masked from iam.sign_in_attempts where email_sha256 = $1', [hex64('email:new-person@example.test')]);
      expect(attempts.map((a) => a.email_masked)).toEqual(['n••••@example.test']);
    });
  });

  test('throttle: the request past iam.otp_requests_per_email_per_10min is refused with an absolute retry time', async () => {
    await withRollback(async (h) => {
      const limit = (await h.sql<{ value: number }>('app_system', "select value::int as value from platform.get_parameter('iam.otp_requests_per_email_per_10min')"))[0]?.value ?? 0;
      expect(limit).toBeGreaterThan(0);
      for (let i = 0; i < limit; i += 1) expect((await h.command(RequestSignIn, anonymous(), requestInput('busy@example.test'))).ok).toBe(true);
      const refused = await h.command(RequestSignIn, anonymous(), requestInput('busy@example.test'));
      expect(refused.ok).toBe(false);
      if (refused.ok) return;
      expect(refused.error.code).toBe('IAM.RATE_LIMITED');
      expect(refused.error.category).toBe('rate_limited');
      expect(Date.parse(String(refused.error.details?.['retryAt']))).toBeGreaterThan(Date.now());
      // The refused request rolled back: no extra attempt row (PLT-1 at command level).
      const rows = await h.sql<{ n: string }>('app_system', 'select count(*)::text as n from iam.sign_in_attempts where email_sha256 = $1', [hex64('email:busy@example.test')]);
      expect(rows[0]?.n).toBe(String(limit));
    });
  });

  test('a failed bot check is refused before any write', async () => {
    await withRollback(async (h) => {
      const result = await h.command(RequestSignIn, anonymous(), requestInput('bot@example.test', { botCheck: 'failed' }));
      expect(!result.ok && result.error.code).toBe('IAM.BOT_CHECK_FAILED');
    });
  });
});

describe('iam.CompleteSignIn', () => {
  test('iam.signup_collects_email_only: first sign-in stores the verified email and nothing else', async () => {
    await withRollback(async (h) => {
      const { ids, email, result } = await completeFirstSignIn(h);
      expect(result.ok && result.value.firstSignIn).toBe(true);
      const points = await h.sql<{ kind: string; status: string; value_normalised: string; is_primary: boolean }>(
        'app_system',
        'select kind, status, value_normalised, is_primary from iam.contact_points where user_id = $1',
        [ids.userId],
      );
      expect(points).toEqual([{ kind: 'email', status: 'verified', value_normalised: email, is_primary: true }]);
      const user = await h.sql<{ signup_host: string; status: string }>('app_system', 'select signup_host, status from iam.users where id = $1', [ids.userId]);
      expect(user).toEqual([{ signup_host: 'app', status: 'active' }]);
      const events = await h.sql<{ type: string; is_urgent: boolean; payload: { user_id: string } }>(
        'app_system',
        "select type, is_urgent, payload from platform.outbox_events where aggregate_id = $1 and type = 'iam.user.created'",
        [ids.userId],
      );
      expect(events).toHaveLength(1);
      expect(events[0]?.is_urgent).toBe(true);
      expect(events[0]?.payload.user_id).toBe(formatTypedId('usr', ids.userId));
      const audit = await h.sql<{ action: string; actor_kind: string }>('app_system', "select action, actor_kind from platform.audit_log where actor_user_id = $1 and object_type = 'session'", [ids.userId]);
      expect(audit).toEqual([{ action: 'login', actor_kind: 'practitioner' }]);
    });
  });

  test('iam.phone_not_auth_factor (app side): no phone method is accepted as an authentication factor', () => {
    for (const method of ['sms_code', 'whatsapp_code', 'phone']) {
      expect(completeSignInInput.shape.authMethod.safeParse(method).success).toBe(false);
    }
    expect(completeSignInInput.shape.authMethod.options).toEqual(['email_link', 'email_code']);
  });

  test('host rules: ops refuses a person who is not active staff, and writes nothing (PLT-1)', async () => {
    await withRollback(async (h) => {
      const { ids, result } = await completeFirstSignIn(h, 'ops');
      expect(!result.ok && result.error.code).toBe('IAM.HOST_NOT_ALLOWED');
      const users = await h.sql('app_system', 'select 1 from iam.users where id = $1', [ids.userId]);
      const events = await h.sql('app_system', 'select 1 from platform.outbox_events where aggregate_id = $1', [ids.userId]);
      expect(users).toHaveLength(0);
      expect(events).toHaveLength(0);
    });
  });

  test('a device not seen before for an existing user emits iam.sign_in.new_device; a known one does not', async () => {
    await withRollback(async (h) => {
      const first = await completeFirstSignIn(h, 'app', 'laptop');
      const again = (device: string) =>
        h.command(CompleteSignIn, anonymous(), {
          host: 'app', userId: first.ids.userId, sessionId: crypto.randomUUID(), aal: 'aal1', authMethod: 'email_link',
          emailNormalised: first.email, emailSha256: hex64(`email:${first.email}`), attemptId: null, deviceLabel: null, deviceSha256: hex64(device),
        });
      expect((await again('laptop')).ok).toBe(true);
      expect((await again('phone')).ok).toBe(true);
      const notices = await h.sql<{ n: string }>('app_system', "select count(*)::text as n from platform.outbox_events where type = 'iam.sign_in.new_device' and payload->>'user_id' = $1", [formatTypedId('usr', first.ids.userId)]);
      expect(notices[0]?.n).toBe('1');
    });
  });

  test('replaying the same Supabase session is idempotent and only raises aal', async () => {
    await withRollback(async (h) => {
      const first = await completeFirstSignIn(h);
      const replay = await h.command(CompleteSignIn, anonymous(), {
        host: 'app', userId: first.ids.userId, sessionId: first.ids.sessionId, aal: 'aal2', authMethod: 'email_code',
        emailNormalised: first.email, emailSha256: hex64(`email:${first.email}`), attemptId: null, deviceLabel: null, deviceSha256: null,
      });
      expect(replay.ok && replay.value.firstSignIn).toBe(false);
      const rows = await h.sql<{ aal: string }>('app_system', 'select aal from iam.session_contexts where session_id = $1', [first.ids.sessionId]);
      expect(rows).toEqual([{ aal: 'aal2' }]);
    });
  });
});

describe('sessions', () => {
  test('iam.revoked_session_reads_nothing (app side): after RevokeSession the actor resolves to signed_out and reads no rows', async () => {
    await withRollback(async (h) => {
      const { ids } = await completeFirstSignIn(h);
      const actor = { kind: 'practitioner' as const, userId: ids.userId, sessionId: ids.sessionId, correlationId: ids.correlationId, locale: 'en', timeZone: 'UTC' };
      const before = await h.query(GetActorContext, actor, { host: 'app', userId: ids.userId, sessionId: ids.sessionId });
      expect(before.ok && before.value.status).toBe('active');
      if (!before.ok || before.value.status !== 'active') return;
      const sessions = await h.query(ListSessions, actor, {});
      expect(sessions.ok && sessions.value.length).toBe(1);

      const revoked = await h.command(RevokeSession, actor, { sessionContextId: before.value.sessionContextId });
      expect(revoked.ok && revoked.value.wasCurrent).toBe(true);

      const after = await h.query(GetActorContext, actor, { host: 'app', userId: ids.userId, sessionId: ids.sessionId });
      expect(after.ok && after.value.status).toBe('signed_out');
      const sessionsAfter = await h.query(ListSessions, actor, {});
      expect(sessionsAfter.ok && sessionsAfter.value).toEqual([]);
      const ownRows = await h.sql('authenticated', 'select 1 from iam.users');
      expect(ownRows).toHaveLength(0);
    });
  });

  test('a session of another user cannot be revoked (IAM.NOT_FOUND)', async () => {
    await withRollback(async (h) => {
      const a = await completeFirstSignIn(h);
      const b = await completeFirstSignIn(h);
      const bView = await h.query(GetActorContext, { kind: 'practitioner', userId: b.ids.userId, sessionId: b.ids.sessionId, correlationId: b.ids.correlationId, locale: 'en', timeZone: 'UTC' }, { host: 'app', userId: b.ids.userId, sessionId: b.ids.sessionId });
      if (!bView.ok || bView.value.status !== 'active') throw new Error('fixture');
      const attempt = await h.command(RevokeSession, { kind: 'practitioner', userId: a.ids.userId, sessionId: a.ids.sessionId, correlationId: a.ids.correlationId, locale: 'en', timeZone: 'UTC' }, { sessionContextId: bView.value.sessionContextId });
      expect(!attempt.ok && attempt.error.code).toBe('IAM.NOT_FOUND');
    });
  });
});
