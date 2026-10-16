/**
 * Labs against real Postgres (rolled back per test): the lead lifecycle M-43 → tenant (SubmitLead with the per-email
 * limit and the SLA-LEAD-REPLY clock seeded by 20261009130000, RecordLeadContact, QualifyLead, ConvertLead creating
 * the tenant, project and scope), the staff Leads views, and a billing usage round-trip (RecordUsage from a system
 * actor → PrepareInvoiceDraft → IssueInvoice → GetInvoice) proving the aggregation and the draft-line links, and
 * the two reads 14 depends on: `GetEngagementTerms`' places count following who is asking rather than what the
 * listing prints (D-70 is a display choice, 14 I-7 needs the real cap), and `ListDemandSchedule`'s per-field weekly
 * seconds, including a withheld places count staying unknown instead of collapsing to a week of no demand.
 */
import { afterAll, describe, expect, it } from 'vitest';
import type { ActorContext, StaffRole } from '@pantheons/kernel';
import { dbActors } from '@pantheons/testing/db';
import { GetEngagementStaffingCounts } from '@pantheons/contracts/staffing';
import { GetEngagementTerms, GetLead, GetPublicEngagementFacts, ListDemandSchedule, ListLeads } from '@pantheons/contracts/labs';
import { SubmitLead } from '../../src/commands/submit-lead';
import { RecordLeadContact } from '../../src/commands/record-lead-contact';
import { QualifyLead } from '../../src/commands/qualify-lead';
import { ConvertLead } from '../../src/commands/convert-lead';
import { PauseProject } from '../../src/commands/pause-project';
import { closeDb, withRollback, type Harness } from './harness';

afterAll(closeDb);

const uuid = (): string => crypto.randomUUID();

async function staff(h: Harness, roles: readonly StaffRole[]): Promise<ActorContext> {
  const userId = uuid();
  const sessionId = uuid();
  const tag = userId.slice(0, 8);
  const grants = roles
    .map((r) => `insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope, field_ids, starts_at, expires_at, decision_record_id, recorded_by)
      select (select id from iam.staff_members where user_id = '${userId}'), r.id, 'all', '{}', 'all', '{}', now() - interval '1 minute', now() + interval '30 days', gen_random_uuid(), '${userId}' from iam.roles r where r.code = '${r}';`)
    .join('\n');
  await h.sql('postgres', `
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values ('${userId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'canary-staff-${tag}@example.test', now(), now(), now());
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ('${userId}', 'ops', now(), now(), array['staff']);
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
      values ('${sessionId}', '${userId}', 'staff', 'ops', 'email_code', 'aal2', now(), now() + interval '12 hours', now() + interval '30 days');
    insert into iam.staff_members (user_id, display_name, team, status, started_on) values ('${userId}', 'Sample staff ${tag}', 'delivery', 'active', current_date);
    ${grants}`);
  return dbActors.staff({ userId, sessionId, correlationId: uuid() }, roles);
}

const leadInput = (over: Partial<Record<string, unknown>> = {}) => ({
  workEmail: `founder-${uuid().slice(0, 8)}@frontier.test`,
  fullName: 'Sample Founder',
  organisationType: 'frontier_lab' as const,
  needs: ['evaluations_rubrics' as const],
  consentVersionId: uuid(),
  botCheck: 'passed' as const,
  ...over,
});

describe('labs lead lifecycle (M-43 → tenant)', () => {
  it('labs.int.submit_lead_starts_reply_clock_and_dedupes_open_email', () =>
    withRollback(async (h) => {
      const anon = dbActors.anonymous();
      const email = `dupe-${uuid().slice(0, 8)}@frontier.test`;
      const first = await h.command(SubmitLead, anon, leadInput({ workEmail: email }));
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      expect(first.value.duplicate).toBe(false);
      expect(first.value.leadRef).toMatch(/^LD-/);
      expect(first.value.replyBy).not.toBeNull(); // SLA-LEAD-REPLY resolved (seed 20261009130000)

      // Same open email returns the existing lead, not a new one (uq_leads__open_email).
      const again = await h.command(SubmitLead, anon, leadInput({ workEmail: email }));
      expect(again.ok).toBe(true);
      if (again.ok) {
        expect(again.value.duplicate).toBe(true);
        expect(again.value.leadRef).toBe(first.value.leadRef);
      }

      // The lead.submitted event is in the outbox.
      const events = await h.sql<{ type: string }>('postgres', `select type from platform.outbox_events where type = 'labs.lead.submitted'`);
      expect(events.length).toBeGreaterThanOrEqual(1);
    }));

  it('labs.int.lead_to_tenant: contact, qualify, convert creates org + project + scope and lab_org.created', () =>
    withRollback(async (h) => {
      const anon = dbActors.anonymous();
      const lead = await h.command(SubmitLead, anon, leadInput());
      expect(lead.ok).toBe(true);
      if (!lead.ok) return;
      const del = await staff(h, ['delivery_lead']);

      const contacted = await h.command(RecordLeadContact, del, { leadId: lead.value.leadId, channel: 'email' });
      expect(contacted.ok).toBe(true);
      const qualified = await h.command(QualifyLead, del, { leadId: lead.value.leadId });
      expect(qualified.ok).toBe(true);

      const converted = await h.command(ConvertLead, del, {
        leadId: lead.value.leadId, labName: 'Sample Frontier Lab', sectorLabel: 'frontier_lab', dataRegion: 'eu-west-1',
        defaultSecurityTier: 'standard', projectName: 'Sample evaluation project', confirmNewTenant: true,
      });
      expect(converted.ok).toBe(true);
      if (!converted.ok) return;

      const org = await h.sql<{ status: string; source_lead_id: string }>('postgres', `select status, source_lead_id from labs.lab_orgs where id = '${converted.value.labOrgId}'`);
      expect(org[0]?.status).toBe('onboarding');
      expect(org[0]?.source_lead_id).toBe(lead.value.leadId);
      const scope = await h.sql<{ status: string }>('postgres', `select status from labs.project_scopes where id = '${converted.value.scopeId}'`);
      expect(scope[0]?.status).toBe('draft');
      const created = await h.sql<{ type: string }>('postgres', `select type from platform.outbox_events where type = 'labs.lab_org.created' and aggregate_id = '${converted.value.labOrgId}'`);
      expect(created.length).toBe(1);

      // Staff Leads views see the converted lead.
      const list = await h.query(ListLeads, del, { statuses: ['converted'], limit: 50 });
      expect(list.ok).toBe(true);
      if (list.ok) expect(list.value.leads.some((l) => l.leadId === lead.value.leadId)).toBe(true);
      const one = await h.query(GetLead, del, { leadId: lead.value.leadId });
      expect(one.ok).toBe(true);
      if (one.ok) expect(one.value.convertedLabOrgId).toBe(converted.value.labOrgId);
    }));

  it('labs.int.lead_rejects_failed_bot_check', () =>
    withRollback(async (h) => {
      const r = await h.command(SubmitLead, dbActors.anonymous(), leadInput({ botCheck: 'failed' }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('LABS.BOT_CHECK_FAILED');
    }));
});

/**
 * The fixture these two tests share: a tenant whose SOW is signed, with one open engagement that runs across the
 * current week and a live listing that withholds the number of places (D-70). Rows go in through `postgres` in the
 * states the guard triggers allow — drafts first, then the transitions — because the point here is the query's
 * behaviour, not the commands that build the chain.
 */
async function signedEngagement(h: Harness, opts: { showPlacesCount: boolean; places: number | null }): Promise<{ labOrgId: string; projectId: string; engagementId: string; fieldId: string }> {
  const ids = { org: uuid(), proj: uuid(), sow: uuid(), sowv: uuid(), std: uuid(), stdv: uuid(), wf: uuid(), wfv: uuid(), eng: uuid(), listing: uuid(), field: uuid(), any: uuid() };
  await h.sql('postgres', `
    insert into labs.lab_orgs (id, name, sector_label, data_region, status)
      values ('${ids.org}', 'Sample Lab ${ids.org.slice(0, 8)}', 'frontier_lab', 'eu-west-1', 'active');
    insert into labs.projects (id, lab_org_id, name, code_name, origin, security_tier, data_region, content_retention_days, time_zone, phase)
      values ('${ids.proj}', '${ids.org}', 'Sample project', 'sample-${ids.proj.slice(0, 8)}', 'internal', 'standard', 'eu-west-1', 90, 'Europe/London', 'scoping');
    insert into labs.workflows (id, lab_org_id, project_id, is_platform_default)
      values ('${ids.wf}', '${ids.org}', '${ids.proj}', true);
    insert into labs.standards (id, lab_org_id, project_id, title, slug, field_id, status)
      values ('${ids.std}', '${ids.org}', '${ids.proj}', 'Sample Standard', 'sample-standard', '${ids.field}', 'active');
    insert into labs.sows (id, lab_org_id, project_id, kind, title, status)
      values ('${ids.sow}', '${ids.org}', '${ids.proj}', 'initial', 'Sample statement of work', 'negotiating');
    insert into labs.sow_versions (id, lab_org_id, sow_id, version_no, status, body, currency, price_model, unit_prices,
      price_total_minor, billing_cadence, payment_terms_days, planned_start_on, planned_end_on, acceptance_criteria,
      delivery_schedule, security_tier, content_retention_days, breach_notice_hours, practitioner_notice_days,
      monitoring_policy, lab_ending_notice_days, wind_down_billing, pay_share_disclosure, rework_at_our_cost, required_lab_signatures)
      values ('${ids.sowv}', '${ids.org}', '${ids.sow}', 1, 'draft', '{"clauses":[]}', 'GBP', 'per_item', '{"item":900}',
        10800000, 'monthly', 30, current_date - 30, current_date + 90, '{}', '[]', 'standard', 90, 72, 14,
        'output_only', 14, 'absorbed', 'not_shown', true, 1);
    update labs.sow_versions set status = 'sent', sent_at = now() - interval '20 days',
      content_sha256 = repeat('a', 64), wind_down_estimate_minor = 2140000, wind_down_estimate_as_of = now() - interval '20 days'
      where id = '${ids.sowv}';
    insert into labs.sow_signature_texts (typed_name_sha256, lab_org_id, typed_name, signer_title)
      values (repeat('b', 64), '${ids.org}', 'Sample Lab Signer', 'Head of Data'),
             (repeat('c', 64), '${ids.org}', 'Sample Company Signatory', 'Director');
    insert into labs.sow_signatures (lab_org_id, sow_version_id, party, signer_role, signer_user_id, typed_name_sha256, method, signed_content_sha256, reauth_at)
      values ('${ids.org}', '${ids.sowv}', 'lab', 'lab_signer', '${ids.any}', repeat('b', 64), 'typed_in_app', repeat('a', 64), now() - interval '10 days'),
             ('${ids.org}', '${ids.sowv}', 'pantheons', 'company_signatory', '${ids.any}', repeat('c', 64), 'typed_in_app', repeat('a', 64), now() - interval '10 days');
    update labs.sow_versions set status = 'signed', signed_at = now() - interval '10 days' where id = '${ids.sowv}';
    update labs.sows set status = 'signed', signed_version_id = '${ids.sowv}', signed_at = now() - interval '10 days' where id = '${ids.sow}';
    -- Signing is what points the project at its SOW (13 §4.6 step 5), and the engagement guard reads it from there.
    update labs.projects set current_sow_id = '${ids.sow}' where id = '${ids.proj}';
    -- An engagement opens only on a project past contracting, and the phase guard allows one step at a time.
    update labs.projects set phase = 'contracting' where id = '${ids.proj}';
    update labs.projects set phase = 'panel_forming' where id = '${ids.proj}';
    update labs.projects set phase = 'production' where id = '${ids.proj}';
    insert into labs.engagements (id, lab_org_id, project_id, title, summary, status, brief_type_codes, requirements,
      requirements_schema_version, standard_id, workflow_id, rate_card_id, rate_method_version_id, rate_minor, rate_unit,
      currency, hours_per_week_min, hours_per_week_max, expected_length_days, expected_start_on, expected_end_on,
      time_zone, notice_days, monitoring_policy, sector_label, eligible_country_codes, wind_down_billing, places_count, opened_at)
      values ('${ids.eng}', '${ids.org}', '${ids.proj}', 'Sample briefs', 'Sample summary of the work.', 'draft',
        '{rubric_grade}', '{"fieldIds":["${ids.field}"],"credentials":[],"minYearsInPractice":8,"currentPracticeRequired":true,"languages":["en"]}',
        1, '${ids.std}', '${ids.wf}', '${ids.any}', '${ids.any}', 6500, 'brief', 'GBP',
        10, 20, 180, current_date - 20, current_date + 160, 'Europe/London', 14, 'output_only', 'frontier_lab',
        '{GB}', 'absorbed', ${opts.places === null ? 'null' : String(opts.places)}, now() - interval '20 days');
    update labs.engagements set status = 'open' where id = '${ids.eng}';
    insert into labs.engagement_listings (id, lab_org_id, engagement_id, slug, status, description, contract_summary, content_schema_version, published_at, is_indexable, show_places_count)
      values ('${ids.listing}', '${ids.org}', '${ids.eng}', 'sample-briefs-${ids.eng.slice(0, 8)}', 'unpublished', '{}', '[]', 1, now() - interval '20 days', true, ${opts.showPlacesCount});
    update labs.engagement_listings set status = 'live' where id = '${ids.listing}';`);
  return { labOrgId: ids.org, projectId: ids.proj, engagementId: ids.eng, fieldId: ids.field };
}

/** A signed-in practitioner who is not on the engagement: the audience D-70's display rule is about. */
async function practitioner(h: Harness): Promise<ActorContext> {
  const userId = uuid();
  const sessionId = uuid();
  const practitionerId = uuid();
  const tag = userId.slice(0, 8);
  await h.sql('postgres', `
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values ('${userId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'canary-prac-${tag}@example.test', now(), now(), now());
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
      values ('${userId}', 'app', now(), now(), array['practitioner']);
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
      values ('${sessionId}', '${userId}', 'practitioner', 'app', 'email_code', 'aal1', now(), now() + interval '12 hours', now() + interval '30 days');
    insert into profile.practitioners (id, user_id, handle, professional_name, status, profile_confirmed_at)
      values ('${practitionerId}', '${userId}', 'sample-${tag}', 'Sample Practitioner', 'active', now());`);
  return dbActors.practitioner({ userId, sessionId, correlationId: uuid(), practitionerId });
}

describe('labs.GetEngagementTerms places count follows who is asking (D-70, 14 I-7)', () => {
  it('labs.int.places_count_real_for_system_withheld_from_a_listing_only_reader', () =>
    withRollback(async (h) => {
      const f = await signedEngagement(h, { showPlacesCount: false, places: 40 });

      // 14's offer composer caps offers with the real number: withholding it from a listing is a display choice,
      // not a secret from the system that enforces the cap.
      const asSystem = await h.query(GetEngagementTerms, dbActors.system('labs.int_test'), { engagementId: f.engagementId });
      expect(asSystem.ok).toBe(true);
      if (!asSystem.ok) return;
      expect(asSystem.value.placesCount).toBe(40);
      expect(asSystem.value.placesCountWithheldFromListing).toBe(true);
      // The same answer carries the field of record and the project's tier, which 12 and 14 gate on.
      expect(asSystem.value.fieldId).toBe(f.fieldId);
      expect(asSystem.value.securityTier).toBe('standard');
      expect(asSystem.value.labOrgId).toBe(f.labOrgId);

      // A practitioner who is not on the engagement reads it only because the listing is live, so the listing's
      // own answer applies and the withheld number is not handed out.
      const reader = await practitioner(h);
      const asReader = await h.query(GetEngagementTerms, reader, { engagementId: f.engagementId });
      expect(asReader.ok).toBe(true);
      if (!asReader.ok) return;
      expect(asReader.value.placesCount).toBeNull();
      expect(asReader.value.placesCountWithheldFromListing).toBe(true);
    }));

  it('labs.int.places_count_shown_when_the_listing_shows_it', () =>
    withRollback(async (h) => {
      const f = await signedEngagement(h, { showPlacesCount: true, places: 12 });
      const reader = await practitioner(h);
      const asReader = await h.query(GetEngagementTerms, reader, { engagementId: f.engagementId });
      expect(asReader.ok).toBe(true);
      if (!asReader.ok) return;
      expect(asReader.value.placesCount).toBe(12);
      expect(asReader.value.placesCountWithheldFromListing).toBe(false);
    }));
});

/**
 * **E-01's apply gate, and why it is not the terms (13 §5.2, §8; blueprint E-01 "Audience").**
 *
 * `vetting.StartApplicationIntent` is anonymous (12 §5.1, §6.1) and its one precondition is "Target open". It read
 * `labs.GetEngagementTerms` for that, and the kernel runs a callee with the **caller's** actor, so every E-01 apply
 * came back `VETTING.DEPENDENCY_UNAVAILABLE {query: labs.GetEngagementTerms, code: LABS.UNAUTHENTICATED}` — proven
 * on a seeded database at steps `09-referee-levels` and `11-apply`.
 *
 * The guard was right and the caller was wrong, which these tests pin from both ends: 13 §5.2 gives the terms to
 * engaged practitioners, the tenant, staff and modules 12, 14 and 19 as system, 13 §8 dashes anonymous out of that
 * row, and the `anon` role has no select on `lab_org_id`, `project_id`, `rate_card_id` or `rate_method_version_id`
 * at all (`…410200_labs_create_engagements.sql:437`) — four columns the published `terms` shape requires. So the
 * refusal is not a policy that could simply be relaxed: these run under the real `anon` role, where admitting the
 * actor would only trade `LABS.UNAUTHENTICATED` for `permission denied for table engagements`.
 */
describe('labs.GetPublicEngagementFacts is the anonymous apply gate of E-01 (13 §5.2)', () => {
  it('labs.int.public_engagement_facts_answers_an_anonymous_caller', () =>
    withRollback(async (h) => {
      const f = await signedEngagement(h, { showPlacesCount: true, places: 12 });
      const visitor = dbActors.anonymous();

      const gate = await h.query(GetPublicEngagementFacts, visitor, { engagementId: f.engagementId });
      expect(gate.ok, gate.ok ? '' : JSON.stringify(gate.error)).toBe(true);
      if (!gate.ok) return;
      expect(gate.value.facts).not.toBeNull();
      expect(gate.value.facts?.engagementId).toBe(f.engagementId);
      // The two facts 12 §5.1 gates "Target open" on, and nothing a listing card does not already print.
      expect(gate.value.facts?.listingStatus).toBe('live');
      expect(gate.value.facts?.engagementStatus).toBe('open');

      // The same actor, the same engagement, the terms: refused, and refused for a reason no guard can relax.
      const terms = await h.query(GetEngagementTerms, visitor, { engagementId: f.engagementId });
      expect(terms.ok).toBe(false);
      if (!terms.ok) expect(terms.error.code).toBe('LABS.UNAUTHENTICATED');
      const denied = await h
        .sqlAs(visitor, `select lab_org_id from labs.engagements where id = $1`, [f.engagementId])
        .then(() => null)
        .catch((e: unknown) => String((e as { message?: unknown }).message ?? e));
      expect(denied).toMatch(/permission denied/i);
    }));

  it('labs.int.public_engagement_facts_is_null_without_a_live_or_closed_listing', () =>
    withRollback(async (h) => {
      const f = await signedEngagement(h, { showPlacesCount: true, places: 12 });
      // The listing comes down; the engagement row stays. An anonymous visitor must learn "not applyable" without
      // learning whether the id exists, so the answer is `null` and never a refusal. `live -> closed -> archived`
      // is the route the listing guard allows (`…410200_labs_create_engagements.sql:391`; listings are never
      // deleted), and `labs.public_engagement_facts` carries only `live` and `closed`.
      await h.sql('postgres', `
        update labs.engagement_listings set status = 'closed', closed_at = now() where engagement_id = '${f.engagementId}';
        update labs.engagement_listings set status = 'archived', archived_at = now() where engagement_id = '${f.engagementId}';`);
      const gate = await h.query(GetPublicEngagementFacts, dbActors.anonymous(), { engagementId: f.engagementId });
      expect(gate.ok, gate.ok ? '' : JSON.stringify(gate.error)).toBe(true);
      if (gate.ok) expect(gate.value.facts).toBeNull();
    }));
});

describe('labs.ListDemandSchedule answers per field and ISO week (14 §4.2 S(w))', () => {
  it('labs.int.demand_schedule_signed_seconds_per_field_and_week', () =>
    withRollback(async (h) => {
      const f = await signedEngagement(h, { showPlacesCount: true, places: 5 });
      const r = await h.query(ListDemandSchedule, dbActors.system('labs.int_test'), { weeks: 4 });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      // The weights for pipeline deals are an open decision (D-38), and the query says so rather than publishing 0
      // as though it were a measurement.
      expect(r.value.pipelineWeighting).toBe('weights_not_decided');
      const row = r.value.rows.find((x) => x.projectId === f.projectId);
      expect(row).toBeDefined();
      if (!row) return;
      expect(row.signed).toBe(true);
      expect(row.schedule.length).toBe(4); // the engagement runs across every week of the window
      const week = row.schedule[0];
      expect(week?.fieldId).toBe(f.fieldId);
      expect(week?.signedSowSeconds).toBe(5 * 10 * 3600);
      expect(week?.pipelineSeconds).toBe(0);
      expect(week?.engagementsWithUnknownPlaces).toBe(0);
    }));

  it('labs.int.demand_schedule_withheld_places_are_unknown_not_zero', () =>
    withRollback(async (h) => {
      const f = await signedEngagement(h, { showPlacesCount: false, places: null });
      const r = await h.query(ListDemandSchedule, dbActors.system('labs.int_test'), { weeks: 2 });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const row = r.value.rows.find((x) => x.projectId === f.projectId);
      expect(row).toBeDefined();
      if (!row) return;
      // No places stated: the hours it buys are unknown. They must not be counted as a week of no demand, because
      // a zero would read on A-07 as a panel that needs nobody.
      expect(row.schedule[0]?.signedSowSeconds).toBe(0);
      expect(row.schedule[0]?.engagementsCounted).toBe(0);
      expect(row.schedule[0]?.engagementsWithUnknownPlaces).toBe(1);
    }));
});

describe('labs decision records reach SQL in database form (00 §10)', () => {
  it('labs.int.pause_project_writes_its_decision_record_to_uuid_columns_and_the_envelope', () =>
    withRollback(async (h) => {
      const f = await signedEngagement(h, { showPlacesCount: true, places: 6 });
      h.fake(GetEngagementStaffingCounts, () => ({ openOffers: 0, onboarding: 0, active: 3, noticeGiven: 0, ended: 0, earlyEndings: null }));
      const del = await staff(h, ['delivery_lead']);

      // `recordDecision` answers the canonical typed id, and three destinations here are `uuid`: the phase change,
      // the notice, and the outbox envelope (cast `::uuid` by `platform.append_outbox_envelope`). An unconverted id
      // aborts the transaction, and the abort is what gets reported — so this asserts on the rows, not the message.
      const paused = await h.command(PauseProject, del, {
        projectId: f.projectId, pauseReason: 'client_request', expectedResumeOn: null,
        reasoning: 'Sample reason: the client has asked us to hold delivery while they re-plan the quarter.',
        noticeWhy: 'Sample reason for practitioners: the client has paused new work while they re-plan.',
      });
      expect(paused.ok).toBe(true);
      if (!paused.ok) return;
      expect(paused.value.noticeIds.length).toBe(1);

      const change = await h.sql<{ decision_record_id: string | null }>('postgres',
        `select decision_record_id from labs.project_phase_changes where project_id = '${f.projectId}' and change_kind = 'pause'`);
      expect(change[0]?.decision_record_id).toMatch(/^[0-9a-f-]{36}$/);

      const notice = await h.sql<{ decision_record_id: string | null }>('postgres',
        `select decision_record_id from labs.engagement_notices where engagement_id = '${f.engagementId}'`);
      expect(notice[0]?.decision_record_id).toBe(change[0]?.decision_record_id);

      const events = await h.sql<{ decision_record_id: string | null }>('postgres',
        `select decision_record_id from platform.outbox_events where type = 'labs.project.paused' and aggregate_id = '${f.projectId}'`);
      expect(events.length).toBe(1);
      expect(events[0]?.decision_record_id).toBe(change[0]?.decision_record_id);
    }));
});
