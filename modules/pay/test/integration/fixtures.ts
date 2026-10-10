/**
 * Fixtures for module 17 integration tests: reference data (contracting entity, provider account, active rail,
 * published rate method and card, open cycle and accounting period) and actors, all written with the owning writer
 * roles inside the rolled-back test transaction. Upstream queries (11, 14, 15) are stubbed. Values are canaries.
 */
import { createDbHarness, dbActors, fixtureIds, type Harness } from '@pantheons/testing/db';
import { defineQuery, fail, formatTypedId, ok, type ActorContext, type Clock, type DecisionRecorder, type QueryDefinition, type StaffRole } from '@pantheons/kernel';
import { ProfileGetWorkAuthorisation, RecordGetLevel, StaffingGetPlacementSummary, StaffingGetPlacementTerms } from '../../src/infra/upstream';
import { GetCommitmentParameter } from '@pantheons/contracts/ops';
import { queries } from '../../src/registry';

export const recordedDecisions: { action: string; reasonCode: string; secondApproverUserId?: string }[] = [];
/**
 * Stands in for 18's kernel RecordDecision. It returns a **typed** id (`dcr_…`), exactly as the real recorder does
 * (`createDecisionRecorder` formats one), so a command that writes it into a uuid column or returns it from a
 * `z.uuid()` output fails here instead of only against a live database.
 */
const recorder: DecisionRecorder = {
  async recordDecision(input) {
    recordedDecisions.push({ action: input.action, reasonCode: input.reasonCode, ...(input.secondApproverUserId ? { secondApproverUserId: input.secondApproverUserId } : {}) });
    const id = crypto.randomUUID();
    return ok({ decisionRecordId: formatTypedId('dcr', id), ref: `DR-2026-10-10-${id.slice(0, 6)}` });
  },
};

const stubs = [
  // 11 answers the declaration inside GetVerificationStatus; only `workAuthorisation` matters to 17.
  // The narrow `profile.GetWorkAuthorisation` 11 owes: two declared countries and nothing else. 17 used to read
  // this out of `GetVerificationStatus`, which meant stubbing an identity record the pay module never looks at.
  defineQuery(ProfileGetWorkAuthorisation, { handler: async () => ok({ residenceCountry: 'GB', taxResidenceCountry: 'GB' }) }),
  defineQuery(RecordGetLevel, { handler: async (_c, i) => ok({ field: i.fieldId ? { fieldId: i.fieldId, levelCode: 'practitioner', rank: 1, since: '2026-10-01T00:00:00.000Z' } : null, byField: [], headline: null, capabilities: [] } as never) }),
  // No placement in these fixtures: both placement reads fail closed, as they do for non-placement work.
  defineQuery(StaffingGetPlacementTerms, { handler: async (_c, _i) => fail({ code: 'STAFFING.NOT_FOUND', category: 'not_found' }) }),
  defineQuery(StaffingGetPlacementSummary, { handler: async (_c, _i) => fail({ code: 'STAFFING.NOT_FOUND', category: 'not_found' }) }),
  defineQuery(GetCommitmentParameter, { handler: async (_c, i) => ok({ key: i.key, value: commitmentValue(i.key), versionNo: 1, effectiveFrom: '2026-10-01T00:00:00.000Z' } as never) }),
];

function commitmentValue(key: string): unknown {
  switch (key) {
    case 'C5.late_credit_bps_per_business_day': return 100;
    case 'C5.late_credit_cap_bps': return 1000;
    case 'C5.late_credit_minimum_minor': return 100;
    case 'C5.late_credit_applies_to_released_holds': return true;
    case 'C5.hold_review_sla_business_days': return 10;
    case 'C2.wind_down_expected_hours_rule': return 'higher_of';
    default: return 0;
  }
}

/**
 * One harness. `clock` runs the real commands on an instant nowhere near the database's own `now()`, because a
 * command must judge due-ness by `ctx.now` (00 §7.2); `stubs` replaces an upstream stub by query name, for the
 * tests that need a placement to exist.
 */
export const createPayHarness = (options: { clock?: Clock; stubs?: readonly QueryDefinition[] } = {}) => {
  const overrides = new Map((options.stubs ?? []).map((q) => [q.descriptor.name, q]));
  const base = (stubs as QueryDefinition[]).filter((q) => !overrides.has(q.descriptor.name));
  return createDbHarness({
    name: 'pay',
    queries: [...(queries as never[]), ...base, ...overrides.values()] as never,
    decisions: recorder,
    flags: { 'pay.payouts_enabled': true },
    ...(options.clock ? { clock: options.clock } : {}),
  });
};

export const harness = createPayHarness();


const one = <T>(rows: T[]): T => { const r = rows[0]; if (r === undefined) throw new Error('fixture returned no row'); return r; };

export interface Reference {
  readonly contractingEntityId: string;
  readonly providerAccountId: string;
  readonly payRailId: string;
  readonly rateMethodVersionId: string;
  readonly rateCardId: string;
  readonly cycleId: string;
}

/** Seeds GB reference data and opens the current cycle and accounting period. */
export async function reference(h: Harness): Promise<Reference> {
  const ce = one(await h.sql<{ id: string }>('writer_pay', `insert into pay.contracting_entities (legal_name, country_code, base_currency, registered_address, statement_legal_text_key, business_calendar_code)
    values ('Canary Ltd', 'GB', 'GBP', '1 Sample Street, London', 'statement.legal.gb', 'gb') returning id`));
  const pa = one(await h.sql<{ id: string }>('writer_pay', `insert into pay.provider_accounts (provider, product, external_account_ref, currency, contracting_entity_id, mode, secrets_ref)
    values ('stripe', 'connect', 'acct_canary', 'GBP', $1, 'test', 'PAY_STRIPE_CANARY') returning id`, [ce.id]));
  const rail = one(await h.sql<{ id: string }>('writer_pay', `insert into pay.pay_rails (country_code, rail, provider_account_id, contracting_entity_id, source_currency, payout_currency, fee_formula, fee_borne_by, speed_min_business_days, speed_max_business_days, priority, status, change_dr_id)
    values ('GB', 'stripe_connect', $1, $2, 'GBP', 'GBP', '{"fixed_minor":0,"fixed_currency":"GBP","bps":0,"fx_bps":0}'::jsonb, 'platform', 1, 2, 1, 'active', gen_random_uuid()) returning id`, [pa.id, ce.id]));
  const rm = one(await h.sql<{ id: string }>('writer_pay', `insert into pay.rate_methods (key, name, status) values ('canary_method', 'Canary method', 'active') returning id`));
  const v = one(await h.sql<{ id: string }>('writer_pay', `insert into pay.rate_method_versions (rate_method_id, version_no, status, location_policy, overrun_cap_kind, overrun_cap_multiple_bps, protected_premium_bps, unit_overrun_rule, wind_down_formula_version, late_credit_formula_version, parameter_snapshot, body)
    values ($1, 1, 'draft', 'parity', 'multiple_of_estimate_max', 15000, 1000, 'hourly_equivalent_to_cap', 'wd_v1', 'lc_v1', '[]'::jsonb, '{}'::jsonb) returning id`, [rm.id]));
  // `pay.get_rate_card` resolves across every active method, and this canary card shares its dimensions
  // (`qualification`, no field, no level, `global`, `hour`) with any card the reference seed plants on the shared
  // database. Identical dimensions tie all the way down to `c.id`, so whichever id sorts first wins and the suite
  // would price against someone else's rate — it did, reading 9500 where the canary says 6000. The id is pinned to
  // the lowest possible value so this card wins that tie whatever else is in force.
  const card = one(await h.sql<{ id: string }>('writer_pay', `insert into pay.rate_cards (id, rate_method_version_id, pay_subject, pay_location_group, rate_minor, rate_unit, currency, estimate_min_seconds, estimate_max_seconds, cap_seconds)
    values ('00000000-0000-7000-8000-000000000001', $1, 'qualification', 'global', 6000, 'hour', 'GBP', 1800, 3600, 7200)
    on conflict (id) do update set rate_method_version_id = excluded.rate_method_version_id, rate_minor = excluded.rate_minor returning id`, [v.id]));
  await h.sql('writer_pay', `update pay.rate_method_versions set status = 'in_review', content_sha256 = repeat('a',64) where id = $1`, [v.id]);
  await h.sql('writer_pay', `update pay.rate_method_versions set status = 'published', effective_from_at = now() - interval '1 day', published_at = now() - interval '1 day', publish_dr_id = gen_random_uuid() where id = $1`, [v.id]);
  await h.sql('writer_pay', `update pay.rate_methods set current_version_id = $1 where id = $2`, [v.id, rm.id]);
  await h.sql('writer_pay', `insert into pay.accounting_periods (period_key) values (to_char(now(), 'YYYY-MM')) on conflict do nothing`);
  // Exactly one cycle is open at a time (uq_pay_cycles__one_open), and the wired pay.open_cycles job keeps one on
  // the shared database. Reuse it when it is there; otherwise open one in a window that starts after every cycle
  // already stored, so the no-overlap exclusion constraint cannot collide with rows another suite left behind.
  const open = await h.sql<{ id: string }>('writer_pay', `select id from pay.pay_cycles where status = 'open' limit 1`);
  const cyc = open[0] ?? one(await h.sql<{ id: string }>('writer_pay', `
    with w as (
      select date_trunc('milliseconds', greatest(now() - interval '11 days',
               coalesce((select max(cutoff_at) from pay.pay_cycles), '-infinity'::timestamptz) + interval '1 second')) as start_at)
    insert into pay.pay_cycles (cadence, period_start_at, cutoff_at, scheduled_pay_on, send_not_before_at, schedule_parameter_version_id, status)
    select 'biweekly', w.start_at, w.start_at + interval '14 days', (w.start_at + interval '19 days')::date,
           date_trunc('day', w.start_at + interval '19 days'), gen_random_uuid(), 'open'
      from w returning id`));
  return { contractingEntityId: ce.id, providerAccountId: pa.id, payRailId: rail.id, rateMethodVersionId: v.id, rateCardId: card.id, cycleId: cyc.id };
}

async function makeUser(h: Harness, host: 'app' | 'ops', kind: 'practitioner' | 'staff', aal: 'aal1' | 'aal2') {
  const ids = fixtureIds();
  await h.sql('writer_iam', `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ($1, $2, now(), now(), array[$3])`, [ids.userId, host, kind]);
  await h.sql('writer_iam', `insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
    values ($1, $2, $3, $4, 'email_code', $5, now(), now() + interval '12 hours', now() + interval '30 days')`, [ids.sessionId, ids.userId, kind, host, aal]);
  return ids;
}

export async function practitioner(h: Harness): Promise<{ actor: ActorContext; practitionerId: string; userId: string }> {
  const ids = await makeUser(h, 'app', 'practitioner', 'aal1');
  const row = one(await h.sql<{ id: string }>('writer_profile', `insert into profile.practitioners (user_id) values ($1) returning id`, [ids.userId]));
  return { actor: dbActors.practitioner({ ...ids, practitionerId: row.id }), practitionerId: row.id, userId: ids.userId };
}

export async function staff(h: Harness, roles: StaffRole[]): Promise<{ actor: ActorContext; userId: string }> {
  const ids = await makeUser(h, 'ops', 'staff', 'aal2');
  const s = one(await h.sql<{ id: string }>('writer_iam', `insert into iam.staff_members (user_id, display_name, team, status, started_on) values ($1, 'CANARY-FINANCE', 'security', 'active', current_date) returning id`, [ids.userId]));
  for (const role of roles) {
    await h.sql('writer_iam', `insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
      select $1, r.id, 'all', 'all', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), $2 from iam.roles r where r.code = $3`, [s.id, ids.userId, role]);
  }
  return { actor: dbActors.staff(ids, roles), userId: ids.userId };
}

export const system = (job: `pay.${string}` = 'pay.int_test') => dbActors.system(job);
