/** MFA enrolment, the grant-expiry job and the practitioner-created subscriber against real Postgres (L5). */
import { formatTypedId, systemActor } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import { CompleteSignIn, EnrollMfaFactor, ExpireGrants, subscribers } from '../../src/registry';
import { anonymous, closeDb, fixtureIds, hex64, withRollback, type Harness } from './harness';

afterAll(closeDb);

async function signedInPractitioner(h: Harness) {
  const ids = fixtureIds();
  const email = `canary-${ids.userId.slice(0, 8)}@example.test`;
  const result = await h.command(CompleteSignIn, anonymous(), {
    host: 'app', userId: ids.userId, sessionId: ids.sessionId, aal: 'aal1', authMethod: 'email_code',
    emailNormalised: email, emailSha256: hex64(email), attemptId: null, deviceLabel: null, deviceSha256: null,
  });
  if (!result.ok) throw new Error(result.error.code);
  return { ids, actor: { kind: 'practitioner' as const, userId: ids.userId, sessionId: ids.sessionId, correlationId: ids.correlationId, locale: 'en', timeZone: 'UTC' } };
}

const tenHashes = (seed: string) => Array.from({ length: 10 }, (_, i) => hex64(`${seed}-${i}`));

describe('iam.EnrollMfaFactor', () => {
  test('refuses an aal1 session (IAM.MFA_NOT_VERIFIED) and writes nothing', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedInPractitioner(h);
      const result = await h.command(EnrollMfaFactor, actor, { factorId: crypto.randomUUID(), sessionAal: 'aal1', recoveryCodeSha256s: tenHashes('a') });
      expect(!result.ok && result.error.code).toBe('IAM.MFA_NOT_VERIFIED');
      expect(await h.sql('app_system', 'select 1 from iam.mfa_recovery_codes where user_id = $1', [ids.userId])).toHaveLength(0);
    });
  });

  test('iam.secrets_never_persisted_in_clear: ten keyed hashes per batch; a new batch supersedes the old one', async () => {
    await withRollback(async (h) => {
      const { actor, ids } = await signedInPractitioner(h);
      expect((await h.command(EnrollMfaFactor, actor, { factorId: crypto.randomUUID(), sessionAal: 'aal2', recoveryCodeSha256s: tenHashes('first') })).ok).toBe(true);
      expect((await h.command(EnrollMfaFactor, actor, { factorId: crypto.randomUUID(), sessionAal: 'aal2', recoveryCodeSha256s: tenHashes('second') })).ok).toBe(true);
      const rows = await h.sql<{ live: string; superseded: string }>(
        'app_system',
        'select count(*) filter (where superseded_at is null)::text as live, count(*) filter (where superseded_at is not null)::text as superseded from iam.mfa_recovery_codes where user_id = $1',
        [ids.userId],
      );
      expect(rows).toEqual([{ live: '10', superseded: '10' }]);
      const session = await h.sql<{ aal: string }>('app_system', 'select aal from iam.session_contexts where session_id = $1', [ids.sessionId]);
      expect(session).toEqual([{ aal: 'aal2' }]);
      const events = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.mfa_factor.enrolled' and aggregate_id = $1", [ids.userId]);
      expect(events).toHaveLength(2);
    });
  });
});

describe('job iam.expire_grants', () => {
  test('emits iam.staff_access.expired once per expired grant with a client-visible audit row per tenant; a rerun does nothing', async () => {
    await withRollback(async (h) => {
      const { ids } = await signedInPractitioner(h);
      const tenant = crypto.randomUUID();
      await h.sql('writer_iam', "insert into iam.staff_members (user_id, display_name, team, status, started_on) values ($1, 'Canary Staff', 'security', 'active', current_date)", [ids.userId]);
      const staff = await h.sql<{ id: string }>('app_system', 'select id from iam.staff_members where user_id = $1', [ids.userId]);
      await h.sql(
        'writer_iam',
        `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
         select $1, r.id, 'listed', array[$2::uuid], 'all', now() - interval '2 days', now() - interval '1 hour', gen_random_uuid(), $3
           from iam.roles r where r.code = 'support_agent'`,
        [staff[0]?.id, tenant, ids.userId],
      );
      const job = systemActor('iam.expire_grants', crypto.randomUUID());
      const first = await h.command(ExpireGrants, job, {});
      expect(first.ok && first.value.expired).toBeGreaterThanOrEqual(1);
      const grantRows = await h.sql<{ id: string }>('app_system', 'select id from iam.access_grants where staff_member_id = $1', [staff[0]?.id]);
      const grantId = grantRows[0]?.id as string;
      const events = await h.sql<{ payload: { grant_id: string } }>('app_system', "select payload from platform.outbox_events where type = 'iam.staff_access.expired' and aggregate_id = $1", [grantId]);
      expect(events.map((e) => e.payload.grant_id)).toEqual([formatTypedId('grt', grantId)]);
      const audit = await h.sql<{ lab_org_id: string; client_visibility: string }>('app_system', 'select lab_org_id, client_visibility from platform.audit_log where access_grant_id = $1', [grantId]);
      expect(audit).toEqual([{ lab_org_id: tenant, client_visibility: 'visible' }]);
      await h.command(ExpireGrants, job, {});
      expect(await h.sql('app_system', "select 1 from platform.outbox_events where type = 'iam.staff_access.expired' and aggregate_id = $1", [grantId])).toHaveLength(1);
    });
  });

  test('only the job actor may run it', async () => {
    await withRollback(async (h) => {
      const result = await h.command(ExpireGrants, systemActor('iam.some_other_job', crypto.randomUUID()), {});
      expect(!result.ok && result.error.category).toBe('forbidden');
    });
  });
});

describe('subscriber iam.on_practitioner_created', () => {
  test('iam.subscribers_idempotent: two deliveries, one effect (receipt first, PLT-3)', async () => {
    await withRollback(async (h) => {
      const { ids } = await signedInPractitioner(h);
      const eventId = crypto.randomUUID();
      const practitionerId = crypto.randomUUID();
      await h.sql(
        'app_system',
        `select * from platform.append_outbox_envelope(jsonb_build_object(
           'id', $1::text, 'type', 'profile.practitioner.created', 'version', 1, 'occurred_at', now(),
           'producer', jsonb_build_object('module', 'profile', 'release', 'int-test'),
           'aggregate', jsonb_build_object('type', 'practitioner', 'id', $2::text),
           'actor', jsonb_build_object('kind', 'system', 'job', 'profile.test'), 'correlation_id', $1::text, 'pii', 'pseudonymous',
           'payload', jsonb_build_object('practitioner_id', $2::text, 'user_id', $3::text)), false)`,
        [eventId, practitionerId, ids.userId],
      );
      const subscription = subscribers[0];
      const event = {
        id: eventId, type: 'profile.practitioner.created' as const, version: 1, occurred_at: new Date().toISOString(),
        producer: { module: 'profile', release: 'int-test' }, aggregate: { type: 'practitioner', id: practitionerId, seq: 1 },
        actor: { kind: 'system' as const, id: null, job: 'profile.test' }, tenant_id: null, subject_practitioner_id: null,
        decision_record_id: null, correlation_id: eventId, causation_id: null, pii: 'pseudonymous' as const,
        payload: { practitioner_id: practitionerId, user_id: ids.userId },
      };
      const deliver = async () => {
        const env = await h.environment(systemActor('iam.on_practitioner_created', eventId));
        const claimed = await h.sql<{ claimed: boolean }>('app_system', "select platform.claim_consumer_receipt('iam.on_practitioner_created', $1, 'outbox') as claimed", [eventId]);
        if (!claimed[0]?.claimed) return 'skipped';
        const result = await subscription.handle(env, event as never);
        return result.ok ? 'processed' : result.error.code;
      };
      expect(await deliver()).toBe('processed');
      expect(await deliver()).toBe('skipped');
      const kinds = await h.sql<{ actor_kinds_held: string[] }>('app_system', 'select actor_kinds_held from iam.users where id = $1', [ids.userId]);
      expect(kinds).toEqual([{ actor_kinds_held: ['practitioner'] }]);
    });
  });
});
