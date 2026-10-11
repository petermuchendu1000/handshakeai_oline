/**
 * Fixtures for staffing integration tests: a harness with the module's queries, synthetic staffing parameters
 * (26 seeds them later; the app fails closed until then) and a country row. Canaries only (33 §3.5).
 */
import { createDbHarness, dbActors, fixtureIds, type Harness } from '@pantheons/testing/db';
import { fail, ok, type ActorContext, type DecisionRecorder, type StaffRole } from '@pantheons/kernel';
import { queries } from '../../src/registry';

/** Records consequential commands' decisions and answers with a fresh DR id (18's kernel is tested there). */
export const recordedDecisions: { action: string; reasonCode: string }[] = [];
const recorder: DecisionRecorder = {
  async recordDecision(input) {
    recordedDecisions.push({ action: input.action, reasonCode: input.reasonCode });
    const id = crypto.randomUUID();
    return ok({ decisionRecordId: id, ref: `DR-2026-10-10-${id.slice(0, 6)}` });
  },
};
const failClosed: DecisionRecorder = { recordDecision: async () => fail({ code: 'STANDING.KERNEL_NOT_WIRED', category: 'internal' }) };

export const harness = createDbHarness({ name: 'staffing', queries: queries as never, decisions: recorder });
export const failClosedHarness = createDbHarness({ name: 'staffing-fail-closed', queries: queries as never, decisions: failClosed });

const one = <T>(rows: T[]): T => {
  const r = rows[0];
  if (r === undefined) throw new Error('fixture returned no row');
  return r;
};

/**
 * Reference rows (26's parameters, the countries list) are owned by the migrator; a test seeds them as the
 * connection superuser. The shared harness sets a restricted role per call, so a `reset role` prefix in one simple
 * (parameter-free) statement runs the insert as the session user, inside the rolled-back transaction. Values are
 * fixed canaries, never interpolated input.
 */
async function asSuperuser(h: Harness, statements: string): Promise<void> {
  await h.sql('app_system', `reset role;\n${statements}`);
}

/** The staffing parameters SubscribeToWaitlist and intake read; 26 seeds them, so a test must provide its own. */
export async function seedWaitlistParameters(h: Harness): Promise<void> {
  const params: [string, string, string, string][] = [
    ['staffing.waitlist_subscribe_limit', 'int', 'requests', '5'],
    ['staffing.waitlist_subscribe_window_seconds', 'int', 'seconds', '3600'],
    ['staffing.waitlist_unconfirmed_ttl_hours', 'int', 'hours', '72'],
    ['staffing.max_waitlist_emails_per_day', 'int', 'emails', '500'],
  ];
  const values = params
    .map(([key, type, unit, value]) => `
      with p as (insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
                 values ('${key}', 'staffing', '${type}', '${unit}', 'int test', false)
                 on conflict (key) do update set unit = excluded.unit returning id)
      insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
      select id, 1, '${value}'::jsonb, now() - interval '1 minute', 'int test', '00000000-0000-0000-0000-000000000000' from p
      on conflict do nothing;`)
    .join('\n');
  await asSuperuser(h, values);
}

/**
 * A country for the waitlist FK. The code is `QY`, from the ISO 3166-1 user-assigned range (`QM`–`QZ`), which is
 * reserved for private use and is never a real country, so this row cannot collide with a real one that a
 * migration, the seeder or a pgTAP fixture creates — `platform.countries` is shared, and `supabase/tests/database`
 * owns `QX` (platform/countries.test.sql) and `GB` (staffing/00_fixtures.test.sql). The insert is inside
 * `withRollback`'s transaction and is undone with it; the non-colliding code is the second defence, for the day
 * something commits here by accident.
 */
export async function seedCountry(h: Harness, code = 'QY', name = 'Sample Country QY', currency = 'GBP'): Promise<void> {
  await asSuperuser(h, `insert into platform.countries (code, name, region_group, default_currency)
    values ('${code}', '${name}', 'europe', '${currency}') on conflict (code) do nothing;`);
}

/** A listed field panel ready for waitlist subscriptions. */
export async function listedPanel(h: Harness, slug = 'sample-panel'): Promise<{ panelId: string; fieldId: string }> {
  const fieldId = crypto.randomUUID();
  const row = one(await h.sql<{ id: string }>('writer_staffing', `
    insert into staffing.panels (field_id, parent_panel_id, slug, display_name_key, is_listed, intake_status, places_remaining)
    values ($1, null, $2, 'panel.sample.name', true, 'waitlist_only', 0) returning id`, [fieldId, slug]));
  return { panelId: row.id, fieldId };
}

export async function staff(h: Harness, roles: StaffRole[]): Promise<{ actor: ActorContext; userId: string }> {
  const ids = fixtureIds();
  await h.sql('writer_iam', `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ($1, 'ops', now(), now(), array['staff'])`, [ids.userId]);
  await h.sql('writer_iam', `insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
    values ($1, $2, 'staff', 'ops', 'email_code', 'aal2', now(), now() + interval '12 hours', now() + interval '30 days')`, [ids.sessionId, ids.userId]);
  const s = one(await h.sql<{ id: string }>('writer_iam', `insert into iam.staff_members (user_id, display_name, team, status, started_on) values ($1, 'CANARY-STAFF', 'supply', 'active', current_date) returning id`, [ids.userId]));
  for (const role of roles) {
    await h.sql('writer_iam', `insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
      select $1, r.id, 'all', 'all', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), $2 from iam.roles r where r.code = $3`, [s.id, ids.userId, role]);
  }
  return { actor: dbActors.staff(ids, roles), userId: ids.userId };
}

export const anon = (): ActorContext => dbActors.anonymous();
export const system = (job: `staffing.${string}` = 'staffing.int_test') => dbActors.system(job);
export const hex = (seed: string): string => seed.padEnd(64, '0').replace(/[^0-9a-f]/g, 'a').slice(0, 64);
