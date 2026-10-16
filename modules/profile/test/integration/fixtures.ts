/**
 * Fixtures for profile integration tests: users, sessions, practitioners and staff grants written with the owning
 * writer roles inside the rolled-back test transaction (no fixture survives a test). Values are canaries, never real
 * personal data (33 §3.5).
 */
import { createDbHarness, dbActors, fixtureIds, type Harness } from '@pantheons/testing/db';
import { fail, formatTypedId, ok, type ActorContext, type DecisionRecorder, type StaffRole } from '@pantheons/kernel';
import { queries } from '../../src/registry';

/** Records what consequential commands asked for and answers with fresh ids (the real kernel is 18's, tested there). */
export const recordedDecisions: { action: string; reasonCode: string; subject: { type: string; id: string }; secondApproverUserId?: string }[] = [];
const recorder: DecisionRecorder = {
  async recordDecision(input) {
    recordedDecisions.push({ action: input.action, reasonCode: input.reasonCode, subject: input.subject, ...(input.secondApproverUserId ? { secondApproverUserId: input.secondApproverUserId } : {}) });
    // The REAL recorder answers a typed id (`standing/src/infra/decision-recorder.ts:105` returns
    // `formatTypedId('dcr', …)`), so this fake must too. A fake that answers a bare uuid has already done the
    // conversion the production code owes, and the suite then proves nothing about the uuid sinks the id
    // reaches — the column, the audit row, the outbox envelope and the command's own `z.uuid()` output.
    const id = formatTypedId('dcr', crypto.randomUUID());
    return ok({ decisionRecordId: id, ref: `DR-2026-10-09-${id.slice(4, 10)}` });
  },
};
const failClosed: DecisionRecorder = { recordDecision: async () => fail({ code: 'STANDING.KERNEL_NOT_WIRED', category: 'internal' }) };

export const harness = createDbHarness({ name: 'profile', queries: queries as never, decisions: recorder, flags: { 'profile.background_checks': true } });
export const failClosedHarness = createDbHarness({ name: 'profile-fail-closed', queries: queries as never, decisions: failClosed });

const one = <T>(rows: T[]): T => {
  const r = rows[0];
  if (r === undefined) throw new Error('fixture returned no row');
  return r;
};

async function makeUser(h: Harness, host: 'app' | 'labs' | 'ops', kind: 'practitioner' | 'staff' | 'lab_member', aal: 'aal1' | 'aal2') {
  const ids = fixtureIds();
  await h.sql('writer_iam', `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ($1, $2, now(), now(), array[$3])`, [ids.userId, host, kind]);
  await h.sql('writer_iam', `insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
    values ($1, $2, $3, $4, 'email_code', $5, now(), now() + interval '12 hours', now() + interval '30 days')`, [ids.sessionId, ids.userId, kind, host, aal]);
  return ids;
}

export async function practitioner(h: Harness): Promise<{ actor: ActorContext; practitionerId: string; userId: string }> {
  const ids = await makeUser(h, 'app', 'practitioner', 'aal1');
  const row = one(await h.sql<{ id: string }>('writer_profile', `insert into profile.practitioners (user_id) values ($1) returning id`, [ids.userId]));
  await h.sql('writer_profile', `insert into profile.practitioner_identities (practitioner_id, preferred_name) values ($1, 'Canary Sample')`, [row.id]);
  await h.sql('writer_profile', `insert into profile.availability (practitioner_id, time_zone) values ($1, 'UTC')`, [row.id]);
  return { actor: dbActors.practitioner({ ...ids, practitionerId: row.id }), practitionerId: row.id, userId: ids.userId };
}

export async function staff(h: Harness, roles: StaffRole[]): Promise<{ actor: ActorContext; userId: string }> {
  const ids = await makeUser(h, 'ops', 'staff', 'aal2');
  const s = one(await h.sql<{ id: string }>('writer_iam', `insert into iam.staff_members (user_id, display_name, team, status, started_on) values ($1, 'CANARY-STAFF', 'security', 'active', current_date) returning id`, [ids.userId]));
  for (const role of roles) {
    await h.sql('writer_iam', `insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
      select $1, r.id, 'all', 'all', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), $2 from iam.roles r where r.code = $3`, [s.id, ids.userId, role]);
  }
  return { actor: dbActors.staff(ids, roles), userId: ids.userId };
}

export const system = (job: `profile.${string}` = 'profile.int_test') => dbActors.system(job);

/** A local SLA-CRED-VERIFY definition (26 seeds the catalogue, 35 R-136; until it does, AddCredential fails closed). */
/**
 * `SLA-CRED-VERIFY` comes from the **real** clock catalogue
 * (`20261010400000_platform_calendar_readers_and_clock_catalogue.sql:280`), so this asserts it rather than
 * inserting one.
 *
 * It used to insert its own definition `on conflict do nothing`, with
 * `allowed_pause_reasons = {waiting_for_practitioner,…}`. Once the catalogue migration seeded the same
 * `(clock_code, version_no)`, that insert became a silent no-op — and because the invented list was the only
 * thing that ever allowed `waiting_for_practitioner`, it had been hiding a real defect: the module passed a
 * reason this clock does not allow, so `needs_attention` failed with 22023 against any seeded database.
 * Asserting the catalogue row keeps the test measuring production's definition, and makes a catalogue change
 * announce itself here instead of quietly changing what is under test.
 */
export async function credVerifyClock(h: Harness): Promise<void> {
  const rows = await h.sql<{ status: string; allowed_pause_reasons: string[] }>(
    'app_system',
    `select status, allowed_pause_reasons from platform.sla_definitions where clock_code = 'SLA-CRED-VERIFY' and status = 'active'`,
  );
  const def = rows[0];
  if (def === undefined) {
    throw new Error("platform.sla_definitions has no active 'SLA-CRED-VERIFY'; the clock catalogue migration (20261010400000) must be applied before this suite runs");
  }
  for (const reason of ['waiting_for_practitioner_documents', 'referred_to_trust_and_safety']) {
    if (!def.allowed_pause_reasons.includes(reason)) {
      throw new Error(`SLA-CRED-VERIFY no longer allows the pause reason '${reason}' (allowed: ${def.allowed_pause_reasons.join(', ')}); 11 pauses the credential clock with it, so one of the two must change`);
    }
  }
}

export const MEDICINE = '0192f2b0-0000-7000-8000-000000000101';
export const CARDIOLOGY = '0192f2b0-0000-7000-8000-000000000112';
export const MEDICAL_LICENCE = '0192f2b0-0000-7000-8000-000000000201';
export const DEGREE_PHD = '0192f2b0-0000-7000-8000-000000000204';

export const protectedNumber = (seed: string) => ({ ciphertextBase64: btoa(`fake:${seed}`), hmac: seed.padEnd(64, '0').replace(/[^0-9a-f]/g, 'a').slice(0, 64), last4: seed.slice(-4) });
