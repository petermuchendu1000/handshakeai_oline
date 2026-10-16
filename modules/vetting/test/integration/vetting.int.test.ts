/**
 * Vetting against real Postgres (rolled back per test): the application lifecycle with the C1 guard, the human
 * decision with reasons, "what would change" and an appeal route (C8), the information-request clock pause, and
 * jurisdiction eligibility answered from data (M-13). Other modules' queries are fakes registered per test.
 */
import { afterAll, describe, expect, it } from 'vitest';
import type { ActorContext, StaffRole } from '@pantheons/kernel';
import { dbActors } from '@pantheons/testing/db';
import { CheckEligibility, GetApplicationStatus, GetApplicantQueue, ListApplications, ListJurisdictionEligibility } from '@pantheons/contracts/vetting';
import { DecideApplication } from '../../src/commands/decide-application';
import { DraftVettingDecision } from '../../src/commands/draft-vetting-decision';
import { ProvideRequestedInformation } from '../../src/commands/provide-requested-information';
import { RequestMoreInformation } from '../../src/commands/request-more-information';
import { SetJurisdictionEligibility } from '../../src/commands/set-jurisdiction-eligibility';
import { StartApplication } from '../../src/commands/start-application';
import { StartApplicationIntent } from '../../src/commands/start-application-intent';
import { WithdrawApplication } from '../../src/commands/withdraw-application';
import { GetConflictExclusions, GetEngagementTerms, GetIdentitySummary, GetLegalDocument, GetPanelCapacity, GetPanelFacts, GetPublicEngagementFacts, GetReusableSteps, GetStandingStatus, GetTaxonomy, ListDeclaredConflicts } from '../../src/infra/upstream';
import { closeDb, withRollback, type Harness } from './harness';

afterAll(closeDb);

const uuid = (): string => crypto.randomUUID();

async function practitioner(h: Harness): Promise<{ actor: ActorContext; practitionerId: string }> {
  const userId = uuid();
  const sessionId = uuid();
  const practitionerId = uuid();
  const tag = userId.slice(0, 8);
  await h.sql('postgres', `
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values ('${userId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'canary-${tag}@example.test', now(), now(), now());
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ('${userId}', 'app', now(), now(), array['practitioner']);
    insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
      values ('${sessionId}', '${userId}', 'practitioner', 'app', 'email_code', 'aal1', now(), now() + interval '12 hours', now() + interval '30 days');
    insert into profile.practitioners (id, user_id, professional_name) values ('${practitionerId}', '${userId}', 'Sample practitioner ${tag}');`);
  return { actor: dbActors.practitioner({ userId, sessionId, practitionerId, correlationId: uuid() }), practitionerId };
}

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
    insert into iam.staff_members (user_id, display_name, team, status, started_on) values ('${userId}', 'Sample staff ${tag}', 'supply', 'active', current_date);
    ${grants}`);
  return dbActors.staff({ userId, sessionId, correlationId: uuid() }, roles);
}

interface Target {
  engagementId: string;
  panelId: string;
  fieldId: string;
  labOrgId: string;
}

/**
 * Fakes for 11, 13, 14, 18, 23: an open engagement, a good-standing practitioner, profile steps as given.
 *
 * Every answer here is the **owner's** published shape, because the descriptors now are: a fake is the only place
 * a module test can disagree with its upstreams, and the shapes these used to answer (a `{ steps }` wrapper on
 * 11's array, `{ excludedUserIds }` for 18's array, a two-field 13 engagement, `label`/`verifiedOn` on 11's
 * credentials) were the drift the production code had been written against. They are spelled out in full rather
 * than cast, so the next owner change breaks this file instead of a run.
 */
/** 14's published `GetPanelFacts.panel` shape, spelled out so an owner change breaks this file rather than a run. */
const panelFacts = (target: Target, at: string) => ({
  panelId: target.panelId, fieldId: target.fieldId, slug: 'sample-field-panel', displayNameKey: 'panels.sample_field',
  intakeStatus: 'open' as const, forecastStatus: 'current' as const, publishedExpectedOn: at.slice(0, 10),
  publishedExpectedAsOf: at, placesRemaining: 5, isListed: true,
});

function upstream(h: Harness, steps: 'done' | 'open', target: Target = { engagementId: uuid(), panelId: uuid(), fieldId: uuid(), labOrgId: uuid() }): Target {
  const at = new Date(Date.now() - 86_400_000).toISOString();
  const today = at.slice(0, 10);
  h.fake(GetEngagementTerms, () => ({
    engagementId: target.engagementId, labOrgId: target.labOrgId, projectId: uuid(), title: 'Sample engagement', summary: 'Sample summary', status: 'open', briefTypeCodes: ['sample'],
    requirements: { fieldIds: [target.fieldId], credentials: [], minYearsInPractice: null, currentPracticeRequired: false, languages: [] }, requirementsSchemaVersion: 1,
    fieldId: target.fieldId, subFieldIds: [], securityTier: 'standard', engagementLeadStaffId: null, standardVersionId: null,
    rateMinor: '12000', rateUnit: 'hour', currency: 'EUR', rateCardId: uuid(), rateMethodVersionId: uuid(), hoursPerWeekMin: 5, hoursPerWeekMax: 20,
    expectedLengthDays: 90, expectedStartOn: today, expectedEndOn: today, timeZone: 'UTC', noticeDays: 14, monitoringPolicy: 'none',
    proctoringScope: null, sectorLabel: 'Sample sector', clientName: null, clientNameDisclosure: 'withheld' as const,
    eligibleCountryCodes: [], workAuthorisationRequired: true, visaSponsorshipOffered: false, isProtected: false, protectedCategories: [],
    protectedPremiumBps: null, paysLessThanPredecessor: false, predecessorEngagementId: null, windDownBilling: 'billed',
    standard: { standardId: uuid(), title: 'Sample standard', liveVersionLabel: null }, reviewSampleRateBps: null,
    placesCount: 5, placesCountWithheldFromListing: false, closesOn: null, openedAt: at, closedAt: null, lockVersion: 1, listing: null,
  // 13's real gate, restated (`modules/labs/src/queries/engagements.ts:32`:
  // `isLabOrStaff(a) || isPractitioner(a) || isSystemActor(a)`). Without it this fake answered **every** actor,
  // which is exactly how the anonymous half of E-01 stayed green here while it was dead in production: the
  // seeded Apply path refused at `StartApplicationIntent` with `LABS.UNAUTHENTICATED` on both of its steps. The
  // restatement is not a policy choice this module may relax — 13 §5.2 and §8 keep anonymous off the terms, and
  // the `anon` role has no select on the four columns the published shape requires
  // (`…410200_labs_create_engagements.sql:437`), so an admitted anonymous caller would meet
  // `permission denied for table engagements` instead.
  }), (a) => a.kind === 'lab_member' || a.kind === 'staff' || a.kind === 'practitioner' || a.kind === 'system');
  // 13's narrower published query for exactly that caller (13 §5.2, E-01/M-05): the apply gate from
  // `labs.public_engagement_facts`, which M-04 and M-05 publish to anyone, so it carries no `authorize` — as
  // `getPublicEngagementFacts` does not.
  h.fake(GetPublicEngagementFacts, () => ({
    facts: { engagementId: target.engagementId, listingStatus: 'live' as const, engagementStatus: 'open', title: 'Sample engagement', closesOn: null, closedAt: null, workAuthorisationRequired: true },
  }));
  h.fake(GetPanelCapacity, () => ({ panelId: target.panelId, intakeStatus: 'open' as const, placesRemaining: 5, asOf: at }));
  // 14's `GetPanelFacts`, by field: the panel of an engagement-target application (12 §3.1 `panel_id` "Always set:
  // the engagement's field panel"). No `authorize` here, so this fake answers the applicant; 14's real gate refuses
  // a practitioner today, and the gap is pinned by its own test below rather than left to this fake to hide.
  h.fake(GetPanelFacts, () => ({ panel: panelFacts(target, at), asOf: at }));
  h.fake(GetStandingStatus, () => ({
    practitionerId: uuid(), status: 'good_standing' as const, accessMode: 'full' as const, activeScopes: [], openAccountReviewCount: 0, openAppealCount: 0,
    activeNoticeCount: 0, nextNoticeEndOn: null, mostUrgent: null, computedAt: at,
  }));
  h.fake(GetConflictExclusions, () => []);
  /*
   * `refreshExclusions` (`src/commands/support.ts:68`) asks 10 "who has declared a conflict about this
   * applicant" while a decision is drafted. 10 registers this query in production
   * (`modules/iam/src/registry.ts:218`); unfaked here it answered `IAM.QUERY_NOT_REGISTERED` and the two C8
   * decision tests failed as `VETTING.DEPENDENCY_UNAVAILABLE` — visible only once the suite started printing
   * `error.details`. Empty is the honest answer for a freshly created applicant nobody has declared anything
   * about, and the exclusion rules themselves are asserted by the conflict tests that fake it non-empty.
   */
  h.fake(ListDeclaredConflicts, () => []);
  h.fake(GetTaxonomy, () => ({
    versionNo: 1, publishedAt: at,
    fields: [{ id: target.fieldId, parentId: null, slug: 'sample-field', label: 'Sample field', synonyms: [], depth: 0, status: 'active' as const }],
    credentialTypes: [], practiceSettings: [],
  }));
  h.fake(GetLegalDocument, () => ({
    legalDocumentId: uuid(), documentKey: 'practitioner_agreement' as const, pageId: 'S-10', route: '/practitioner-agreement', audience: 'practitioners' as const, hubGroup: 'practitioners' as const,
    versionId: uuid(), versionNo: 1, versionLabel: 'v1.0', effectiveOn: today, publishedAt: at, isMaterial: true, nonMaterialReason: null,
    plainSummary: [], changeSummary: 'First version', sourceSha256: 'a'.repeat(64), pdfFileId: null, docxFileId: null, status: 'in_force' as const,
    isArchive: false, supersededAt: null, pendingVersion: null, changeStrip: [], ownAcceptance: null,
  }));
  h.fake(GetIdentitySummary, () => ({ hasLegalName: true, legalNameLocked: false, residenceCountry: null, taxResidenceCountry: null, identityStatus: 'passed' as const, eligibilityStatus: 'eligible' as const }));
  // 11 answers a bare array. `availability` is in it now — 11 added the step kind to `GetReusableSteps` because
  // 12 plans the step as `required` and nothing could mark it done, which is what kept these four tests red and
  // made `under_review` unreachable in production. `phone` is still absent: it is optional, and 12 learns it from
  // `iam.contact_point.verified` rather than from 11.
  const kinds = ['profile', 'credentials', 'identity', 'work_authorisation', 'availability', 'background_check'] as const;
  h.fake(GetReusableSteps, () => kinds.map((kind) => (steps === 'done'
    ? { kind, status: 'done' as const, doneAt: at, reusableUntil: null, blockingReason: null }
    : { kind, status: 'not_started' as const, doneAt: null, reusableUntil: null, blockingReason: null })));
  return target;
}

/**
 * `SLA-APP-DECIDE` in calendar days, so these tests need no business calendar.
 *
 * 26 now seeds `SLA-APP-DECIDE` v1 as `active` (in `business_days` on a `contracting_entity` calendar), and
 * `uq_sla_definitions__active` is a partial unique index on `clock_code where status = 'active'`. So the blind
 * insert this used to do failed with `duplicate key value violates unique constraint
 * "uq_sla_definitions__active"` from the moment that seed landed — a fixture that could only pass on a database
 * nobody else had touched. It steps the active definition aside instead, which
 * `sla_definitions__immutable_after_active` permits (`active -> superseded` is its one allowed transition), and
 * takes the next free `version_no` rather than a fixed 99 so it cannot collide with
 * `uq_sla_definitions__clock_code__version_no` either. Every statement here is inside the test's transaction and
 * rolls back with it, so the shared database is left exactly as it was found.
 */
async function defineDecisionClock(h: Harness): Promise<void> {
  await h.sql('postgres', `
    with p as (insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
               values ('vetting.int_test_app_decide_days', 'vetting', 'int', 'days', 'int test', false) returning id)
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    select id, 1, '10'::jsonb, now() - interval '1 minute', 'int test', '00000000-0000-0000-0000-000000000000' from p;
    update platform.sla_definitions set status = 'superseded' where clock_code = 'SLA-APP-DECIDE' and status = 'active';
    insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit, target_parameter_key, calendar_rule, allowed_pause_reasons, owner_module)
    select 'SLA-APP-DECIDE', coalesce(max(version_no), 0) + 1, 'active', 'Application decision (test)', 'vetting.application.completed', 'vetting.decision.issued', 'calendar_days',
           'vetting.int_test_app_decide_days', 'practitioner_residence', array['waiting_for_applicant', 'requirements_changed'], 'vetting'
      from platform.sla_definitions where clock_code = 'SLA-APP-DECIDE';`);
}

const startInput = (t: Target) => ({ targetType: 'engagement' as const, engagementId: t.engagementId, panelId: null, source: 'direct' as const, idempotencyKey: `apply-${uuid()}` });

describe('StartApplication and the C1 guard', () => {
  it('fails closed when the C1 threshold cannot be read', () =>
    withRollback(async (h) => {
      const t = upstream(h, 'open');
      const p = await practitioner(h);
      delete h.world.commitments['C1.unpaid_step_max_seconds'];
      const r = await h.command(StartApplication, p.actor, startInput(t));
      expect(r.ok).toBe(false);
      // The code, not just the refusal: this asserted `ok === false` alone, and so passed for a year on the
      // unrelated `no_panel` dead end in `resolveTarget` — a green test for a path it never reached. `C1.…` is a
      // commitment parameter, which the harness's reader fails closed as `PgParameterReader` does (25 owns them).
      if (!r.ok) expect(r.error.code).toBe('PLATFORM.PARAMETER_MISSING');
    }));

  it('refuses a checklist whose unpaid step is over the C1 threshold (VET-4)', () =>
    withRollback(
      async (h) => {
        const t = upstream(h, 'open');
        const p = await practitioner(h);
        const r = await h.command(StartApplication, p.actor, startInput(t));
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error.code).toBe('VETTING.C1_STEP_TEMPLATE_INVALID');
      },
      { commitments: { 'C1.unpaid_step_max_seconds': 120 } },
    ));

  it('starts one application per target and lists it for its owner only', () =>
    withRollback(async (h) => {
      const t = upstream(h, 'open');
      const p = await practitioner(h);
      const r = await h.command(StartApplication, p.actor, startInput(t));
      expect(r.ok, r.ok ? '' : JSON.stringify(r.error)).toBe(true);
      if (!r.ok) return;
      expect(r.value.status).toBe('in_progress');
      expect(r.value.ref).toMatch(/^AP-[0-9A-Z]{6}$/);

      const again = await h.command(StartApplication, p.actor, startInput(t));
      expect(again.ok).toBe(false);
      if (!again.ok) expect(again.error.code).toBe('VETTING.ALREADY_APPLIED');

      const mine = await h.query(ListApplications, p.actor, {});
      expect(mine.ok && mine.value.map((a) => a.applicationId)).toEqual([r.value.applicationId]);
      const other = await practitioner(h);
      const theirs = await h.query(ListApplications, other.actor, {});
      expect(theirs.ok && theirs.value).toEqual([]);
      const status = await h.query(GetApplicationStatus, other.actor, { applicationId: r.value.applicationId });
      expect(status.ok && status.value).toBeNull();

      const own = await h.query(GetApplicationStatus, p.actor, { applicationId: r.value.applicationId });
      expect(own.ok, own.ok ? '' : JSON.stringify(own.error)).toBe(true);
      if (!own.ok || !own.value) return;
      const kinds = own.value.steps.map((s) => s.kind);
      expect(kinds).toEqual(expect.arrayContaining(['profile', 'credentials', 'availability', 'identity', 'decision']));
      // C1: every unpaid step is within the threshold that was in force.
      for (const s of own.value.steps.filter((x) => !x.isPaid)) expect(s.estimateMaxSeconds).toBeLessThanOrEqual(300);

      const outbox = await h.sql<{ n: number }>('postgres', `select count(*)::int as n from platform.outbox_events where type = 'vetting.application.started' and aggregate_id = $1`, [r.value.applicationId]);
      expect(outbox[0]?.n).toBe(1);
    }));

  /**
   * **A tripwire, not a happy path.** The fakes above answer every actor, because a fake with no `authorize` is
   * allow-all (`packages/kernel/src/query.ts:84`) — which is how a module test can pass a call the real registry
   * refuses with FORBIDDEN. This test states 14's **published** gate instead of hiding it, so the gap is asserted
   * rather than silently papered over by a permissive fake.
   *
   * 14 gates `staffing.GetPanelFacts` `either(isSystemActor, staff('supply_ops', 'delivery_lead',
   * 'vetting_reviewer', 'qa_lead', 'ts_lead'))` (`modules/staffing/src/queries/get-panel-facts.ts:22`), and E-01
   * runs `StartApplication` and `GetApplyCard` as the **applicant**. So today a practitioner cannot start an
   * engagement application at all, and this pins that.
   *
   * **Owed by 14**: `isPractitioner` on `getPanelFacts` (and on `getPanelField`, which is `isSystemActor` only, and
   * `getPanelCapacity`, for the panel-target branch of `resolveTarget`). It discloses nothing new — 14's own note
   * on the query says the facts are "the ones `staffing.public_panels_v` already publishes to anyone" — and 13
   * settled the identical question for the identical journey by admitting the applicant to `GetEngagementTerms`
   * (`modules/labs/src/queries/engagements.ts:32`).
   *
   * **When 14 closes the gap this test fails**, which is the point: it then has to be deleted and the three
   * engagement journeys above stop needing a permissive `GetPanelFacts` fake.
   */
  it("is refused by 14's gate on GetPanelFacts, so a practitioner cannot start an engagement application", () =>
    withRollback(async (h) => {
      const t = upstream(h, 'open');
      const at = new Date(Date.now() - 86_400_000).toISOString();
      h.fake(
        GetPanelFacts,
        () => ({ panel: panelFacts(t, at), asOf: at }),
        (actor) => actor.kind === 'system' || actor.kind === 'staff',
      );
      const p = await practitioner(h);
      const r = await h.command(StartApplication, p.actor, startInput(t));
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error.code).toBe('VETTING.DEPENDENCY_UNAVAILABLE');
        expect(r.error.details).toMatchObject({ query: 'staffing.GetPanelFacts', code: 'STAFFING.FORBIDDEN' });
      }
    }));

  it('lets the practitioner withdraw an open application', () =>
    withRollback(async (h) => {
      const t = upstream(h, 'open');
      const p = await practitioner(h);
      const r = await h.command(StartApplication, p.actor, startInput(t));
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      const w = await h.command(WithdrawApplication, p.actor, { applicationId: r.value.applicationId });
      expect(w.ok, w.ok ? '' : JSON.stringify(w.error)).toBe(true);
      const twice = await h.command(WithdrawApplication, p.actor, { applicationId: r.value.applicationId });
      expect(twice.ok).toBe(false);
    }));
});

/**
 * **E-01's anonymous half, which nothing drove until now.** `StartApplicationIntent` is the first command of the
 * Apply path (E-01 field 1–3 and the sticky apply bar on M-05; 12 §5.1), and it had never been executed against a
 * real database by any test: the signed-in `StartApplication` above has no rate-limit call, so the suite was green
 * while the anonymous path was dead for every visitor.
 *
 * What it was dead on: the two `platform.check_rate_limit` calls passed `vetting.intent.email` / `vetting.intent.ip`
 * — **two** dots — and the kernel's insert violated `ck_rate_limit_counters__policy_key` (`^[a-z_]+\.[a-z0-9_]+$`,
 * one dot; 26 §2.2). Postgres 23514 aborted the command transaction, so the visitor got `VETTING.INTERNAL` and no
 * intent was ever written. The subject keys were a bare sha256 with no `<kind>:` prefix, which
 * `ck_rate_limit_counters__subject_key` refuses next. Both shapes are asserted here, from the counter rows the
 * command actually wrote, so a future caller cannot regress either half silently.
 */
describe('StartApplicationIntent: E-01 anonymous apply (12 §5.1)', () => {
  const hex = (c: string): string => c.repeat(64);

  /** The agreement version rendered beside the button must be the one in force (C19), so the fake pins its id. */
  function agreement(h: Harness): string {
    const versionId = uuid();
    const at = new Date(Date.now() - 86_400_000).toISOString();
    h.fake(GetLegalDocument, () => ({
      legalDocumentId: uuid(), documentKey: 'practitioner_agreement' as const, pageId: 'S-10', route: '/practitioner-agreement', audience: 'practitioners' as const, hubGroup: 'practitioners' as const,
      versionId, versionNo: 1, versionLabel: 'v1.0', effectiveOn: at.slice(0, 10), publishedAt: at, isMaterial: true, nonMaterialReason: null,
      plainSummary: [], changeSummary: 'First version', sourceSha256: hex('a'), pdfFileId: null, docxFileId: null, status: 'in_force' as const,
      isArchive: false, supersededAt: null, pendingVersion: null, changeStrip: [], ownAcceptance: null,
    }));
    return versionId;
  }

  const intentInput = (t: Target, agreementVersionId: string, emailSha256: string, ipSha256: string) => ({
    targetType: 'engagement' as const, engagementId: t.engagementId, panelId: null,
    displayName: 'Sample applicant', emailSha256, ipSha256, linkedinUrl: null, declaresNoLinkedin: true,
    registryUrl: null, agreementVersionId, eligibilityAck: true as const, source: 'listing' as const, botCheck: 'passed' as const,
  });

  it('writes the intent and both rate-limit counters in the shapes 26 §2.2 admits', () =>
    withRollback(async (h) => {
      const t = upstream(h, 'open');
      const versionId = agreement(h);
      const r = await h.command(StartApplicationIntent, dbActors.anonymous(uuid()), intentInput(t, versionId, hex('b'), hex('c')));
      expect(r.ok, r.ok ? '' : JSON.stringify(r.error)).toBe(true);
      if (!r.ok) return;

      const stored = await h.sql<{ n: number }>('postgres', `select count(*)::int as n from vetting.application_intents where id = $1 and engagement_id = $2`, [r.value.intentId, t.engagementId]);
      expect(stored[0]?.n).toBe(1);

      // The rows the command wrote, not a restatement of the literals: `rate_limit_counters` is system-scope.
      const counters = await h.sql<{ policy_key: string; subject_key: string; hit_count: number }>(
        'postgres',
        `select policy_key, subject_key, hit_count from platform.rate_limit_counters where policy_key like 'vetting.%' order by policy_key`,
      );
      expect(counters.map((c) => c.policy_key)).toEqual(['vetting.intent_email', 'vetting.intent_ip']);
      expect(counters.map((c) => c.subject_key)).toEqual([`email:${hex('b')}`, `ip:${hex('c')}`]);
      for (const c of counters) {
        expect(c.policy_key).toMatch(/^[a-z_]+\.[a-z0-9_]+$/);
        expect(c.subject_key).toMatch(/^[a-z_]+:[0-9a-zA-Z_-]+$/);
        expect(c.hit_count).toBe(1);
      }
    }));

  /**
   * **The second defect of this one path, found the day after the first.** With the rate-limit policy key fixed
   * (commit `fe31436`) the command got as far as its target check and died there instead:
   * `VETTING.DEPENDENCY_UNAVAILABLE {query: labs.GetEngagementTerms, code: LABS.UNAUTHENTICATED}`, on seed steps
   * `09-referee-levels` and `11-apply` both. The actor is anonymous — the only actor 12 §5.1 and §6.1 admit here —
   * and the kernel runs a callee with the caller's actor, so the terms were being asked for as `anon`.
   *
   * This test is what was missing: it drives the real command as the real anonymous actor and asserts the row
   * landed, while the `GetEngagementTerms` fake above now carries 13's real gate. Route the gate back onto the
   * terms and this fails the way production did, rather than passing on a fake that answers everyone.
   */
  it('gates an engagement target on 13 public facts, not the terms an anonymous caller may never read', () =>
    withRollback(async (h) => {
      const t = upstream(h, 'open');
      const versionId = agreement(h);
      const visitor = dbActors.anonymous(uuid());

      // The terms, as this very actor: refused. The command must therefore not be reading them.
      const terms = await h.query(GetEngagementTerms, visitor, { engagementId: t.engagementId });
      expect(terms.ok).toBe(false);
      if (!terms.ok) expect(terms.error.code).toBe('LABS.UNAUTHENTICATED');

      const r = await h.command(StartApplicationIntent, visitor, intentInput(t, versionId, hex('f'), hex('a')));
      expect(r.ok, r.ok ? '' : JSON.stringify(r.error)).toBe(true);
      if (!r.ok) return;

      // 12 §3.1 and `ck_application_intents__target`: an engagement intent carries the engagement and no panel.
      // The panel is `StartApplication`'s to resolve, as the practitioner or as system — both may ask 14.
      const rows = await h.sql<{ engagement_id: string | null; panel_id: string | null; target_type: string }>(
        'postgres',
        `select engagement_id, panel_id, target_type from vetting.application_intents where id = $1`,
        [r.value.intentId],
      );
      expect(rows[0]?.target_type).toBe('engagement');
      expect(rows[0]?.engagement_id).toBe(t.engagementId);
      expect(rows[0]?.panel_id).toBeNull();
    }));

  it('refuses a target whose listing 13 does not publish (12 §5.1 TARGET_CLOSED)', () =>
    withRollback(async (h) => {
      const t = upstream(h, 'open');
      const versionId = agreement(h);
      // 13 answers `facts: null` for an engagement with no live or closed listing: not an outage, a shut target.
      h.fake(GetPublicEngagementFacts, () => ({ facts: null }));
      const r = await h.command(StartApplicationIntent, dbActors.anonymous(uuid()), intentInput(t, versionId, hex('1'), hex('2')));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('VETTING.TARGET_CLOSED');
    }));

  it('refuses the email hash over `iam.otp_requests_per_email_per_10min` with a retry time', () =>
    withRollback(async (h) => {
      const t = upstream(h, 'open');
      const versionId = agreement(h);
      const actor = dbActors.anonymous(uuid());
      const limits = await h.sql<{ value: number }>('postgres', `select (select value from platform.get_parameter('iam.otp_requests_per_email_per_10min', now()))::int as value`);
      const limit = limits[0]?.value ?? 0;
      expect(limit).toBeGreaterThan(0);

      // The upsert on (email_sha256, target) makes every call but the first a refresh of the same intent (12 §5.1).
      for (let i = 0; i < limit; i += 1) {
        const ok_ = await h.command(StartApplicationIntent, actor, intentInput(t, versionId, hex('d'), hex('e')));
        expect(ok_.ok, ok_.ok ? '' : `call ${i + 1}: ${JSON.stringify(ok_.error)}`).toBe(true);
      }
      const over = await h.command(StartApplicationIntent, actor, intentInput(t, versionId, hex('d'), hex('e')));
      expect(over.ok).toBe(false);
      if (!over.ok) {
        expect(over.error.code).toBe('VETTING.RATE_LIMITED');
        // 00 §11 P5: an absolute retry time, never a countdown.
        expect(typeof (over.error.details as { retryAt?: unknown }).retryAt).toBe('string');
      }
    }));
});

/**
 * **These four tests are red on an owner gap in 11, not on anything in this file. Do not weaken them.**
 *
 * `underReview` needs `StartApplication` to reach `under_review`, which `commands/start-application.ts` does only
 * when `isApplicantWorkDone(plan.steps)` holds: every `required`/`client_required` step `done` or `not_required`
 * (`domain/application.ts:248`). `commands/checklist.ts:141` plans `availability` as `required` — correctly: the
 * blueprint's onboarding stepper is "Profile · Credentials · Availability"
 * (`design_research/blueprint/03_practitioner_app_E01-E28.md:157`) and 12 §3.1 lists the kind.
 *
 * Nothing can mark it done. 11 owns availability (`profile.availability`, `profile.SetAvailability`, 11 §5.2
 * `GetAvailability`, which 11 publishes to the owner, the system and 14 — not to 12), and
 * `profile.GetReusableSteps`, the query 11 publishes *for* 12, enumerates its step kinds as
 * `['profile', 'credentials', 'identity', 'work_authorisation', 'background_check']`
 * (`packages/contracts/src/profile/descriptors.ts:160`). So `gatherFacts` never receives an `availability` fact,
 * the step stays `not_started` for ever, `isApplicantWorkDone` is never true, and **no application can reach
 * `under_review` at all** — which makes the whole human decision path (`DraftVettingDecision`,
 * `RequestMoreInformation`, `DecideApplication`, C8) unreachable in production, not only here.
 *
 * Measured, not assumed: with every other step faked `done`, the written checklist is
 * `availability required not_started` · `credentials required done` · `decision required locked` ·
 * `identity required done` · `phone optional not_started` · `profile required done` ·
 * `work_authorisation required done`. `phone` is `optional`, so `availability` is the only blocker.
 *
 * **Owed by 11**: `availability` in `profile.GetReusableSteps`' step kinds (its doc calls that query "reuse facts
 * per step kind (12, 14 sync)", so that is its home), or `GetAvailability` opened to 12. A `profile.availability.
 * changed` subscriber alone is not enough — 12 also needs the state at plan time for a practitioner who set
 * availability before applying, and an event only fires on change. 12's `phone` row has exactly that pair already
 * (`subscribers.ts:98` hints `phone` done from `iam.contact_point.verified`), which is the shape to copy.
 */
describe('the human decision (C8)', () => {
  async function underReview(h: Harness) {
    const t = upstream(h, 'done');
    await defineDecisionClock(h);
    const p = await practitioner(h);
    const r = await h.command(StartApplication, p.actor, startInput(t));
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return { t, p, applicationId: r.value.applicationId, status: r.value.status };
  }

  it('goes straight to a person when every step is reused, with a running decision clock', () =>
    withRollback(async (h) => {
      const { p, applicationId, status } = await underReview(h);
      expect(status).toBe('under_review');
      const own = await h.query(GetApplicationStatus, p.actor, { applicationId });
      expect(own.ok && own.value?.decisionDueOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const clocks = await h.sql<{ n: number }>('postgres', `select count(*)::int as n from platform.sla_clocks where subject_id = $1 and clock_code = 'SLA-APP-DECIDE'`, [applicationId]);
      expect(clocks[0]?.n).toBe(1);
    }));

  it('stays in progress, never under review without a clock, when SLA-APP-DECIDE is not defined', () =>
    withRollback(async (h) => {
      // The property is "no clock definition means no `under_review`", so the test establishes that premise itself
      // rather than relying on 26 not having seeded `SLA-APP-DECIDE` yet. It has since seeded it, and this test
      // then asserted the opposite of what the code now does — a test that could only pass before that migration
      // landed. The supersede rolls back with the transaction (`active -> superseded` is the one change
      // `sla_definitions__immutable_after_active` allows).
      await h.sql('postgres', `update platform.sla_definitions set status = 'superseded' where clock_code = 'SLA-APP-DECIDE' and status = 'active'`);
      const t = upstream(h, 'done');
      const p = await practitioner(h);
      const r = await h.command(StartApplication, p.actor, startInput(t));
      expect(r.ok && r.value.status, r.ok ? '' : JSON.stringify(r.error)).toBe('in_progress');
      const clocks = await h.sql<{ n: number }>('postgres', `select count(*)::int as n from platform.sla_clocks where clock_code = 'SLA-APP-DECIDE' and subject_id = $1`, [r.ok ? r.value.applicationId : '00000000-0000-0000-0000-000000000000']);
      expect(clocks[0]?.n).toBe(0);
    }));

  it('issues a decline with reasons, what would change, a role label and an appeal route; a DR per decision', () =>
    withRollback(async (h) => {
      const { p, applicationId } = await underReview(h);
      const reviewer = await staff(h, ['vetting_reviewer']);

      const forbidden = await h.command(DraftVettingDecision, p.actor, { applicationId, outcome: 'decline', reasonCode: 'APP/meets_panel_requirements', reasoning: 'x' });
      expect(forbidden.ok).toBe(false);

      const draft = await h.command(DraftVettingDecision, reviewer, {
        applicationId, outcome: 'decline', reasonCode: 'APP/credential_not_verifiable',
        reasoning: 'The sample credential could not be matched to the field. The panel needs a verified registration.',
        whatWouldChange: 'A verified registration in the field would change this decision.',
      });
      if (!draft.ok) throw new Error(`draft: ${JSON.stringify(draft.error)}`);
      const lock = await h.sql<{ lock_version: number }>('postgres', `select lock_version from vetting.vetting_decision_drafts where id = $1`, [draft.value.draftId]);
      const decided = await h.command(DecideApplication, reviewer, { draftId: draft.value.draftId, previewSnapshotSha256: draft.value.previewSnapshotSha256, lockVersion: lock[0]?.lock_version ?? 0 });
      if (!decided.ok) throw new Error(`decide: ${JSON.stringify(decided.error)}`);
      expect(decided.value.status).toBe('issued');
      expect(h.world.decisions.some((d) => d.action === 'APP/decline')).toBe(true);

      const own = await h.query(GetApplicationStatus, p.actor, { applicationId });
      if (!own.ok || !own.value) throw new Error('status');
      expect(own.value.status).toBe('decided');
      const d = own.value.currentDecision;
      expect(d?.outcome).toBe('decline');
      expect(d?.whatWouldChange).toContain('verified registration');
      expect(d?.reviewRoute).not.toBeNull();
      expect(d?.decidedByRoleLabel).toBeTruthy();
      // D-40: the practitioner sees a role, never the reviewer's name.
      expect(JSON.stringify(own.value)).not.toContain('Sample staff');
    }));

  it('pauses the decision clock while information is requested and resumes it when provided', () =>
    withRollback(async (h) => {
      const { p, applicationId } = await underReview(h);
      const reviewer = await staff(h, ['vetting_reviewer']);
      const asked = await h.command(RequestMoreInformation, reviewer, {
        applicationId, reasonCode: 'APP/information_needed', reasoning: 'The registration number is needed to verify the credential.',
        requestedItem: { item_kind: 'clarification', label: 'Your registration number' }, idempotencyKey: `ask-${uuid()}`,
      });
      if (!asked.ok) throw new Error(`ask: ${JSON.stringify(asked.error)}`);
      expect(h.world.decisions.map((d) => d.action)).toEqual(expect.arrayContaining(['APP/request_info', 'CLOCK/application_pause']));
      const paused = await h.query(GetApplicationStatus, p.actor, { applicationId });
      expect(paused.ok && paused.value?.isPaused).toBe(true);

      const empty = await h.command(ProvideRequestedInformation, p.actor, { applicationId, idempotencyKey: `give-${uuid()}` });
      expect(empty.ok).toBe(false);
      const given = await h.command(ProvideRequestedInformation, p.actor, { applicationId, responseText: 'Sample registration 0000', idempotencyKey: `give-${uuid()}` });
      expect(given.ok, given.ok ? '' : JSON.stringify(given.error)).toBe(true);
      const events = await h.sql<{ event_type: string }>('postgres', `select e.event_type from platform.sla_clock_events e join platform.sla_clocks c on c.id = e.clock_id where c.subject_id = $1 order by e.recorded_at, e.event_type`, [applicationId]);
      expect(events.map((e) => e.event_type)).toEqual(expect.arrayContaining(['paused', 'resumed']));
    }));

  it('shows staff the queue and never lets a system actor decide', () =>
    withRollback(async (h) => {
      const { applicationId } = await underReview(h);
      const reviewer = await staff(h, ['vetting_reviewer']);
      const queue = await h.query(GetApplicantQueue, reviewer, {} as never);
      expect(queue.ok, queue.ok ? '' : JSON.stringify(queue.error)).toBe(true);
      if (queue.ok) expect(JSON.stringify(queue.value)).toContain(applicationId);
      const sys = await h.command(DraftVettingDecision, dbActors.system('vetting.int_test'), { applicationId, outcome: 'admit', reasonCode: 'APP/meets_panel_requirements', reasoning: 'x' });
      expect(sys.ok).toBe(false);
      if (!sys.ok) expect(sys.error.code).toMatch(/FORBIDDEN|UNAUTHORI[SZ]ED/);
    }));
});

describe('jurisdiction eligibility (M-13)', () => {
  it('answers from data: listed rows as set by a legal approver, unlisted countries as "not yet"', () =>
    withRollback(async (h) => {
      const legal = await staff(h, ['legal_approver']);
      const set = await h.command(SetJurisdictionEligibility, legal, {
        countryCode: 'GB', eligibility: 'eligible', waitlistAllowed: false, reasonCode: 'ELIGIBILITY/jurisdiction_set', reasoning: 'Sample: a contracting entity is in place.',
      });
      if (!set.ok) throw new Error(`set: ${JSON.stringify(set.error)}`);
      expect(h.world.decisions.some((d) => d.action === 'ELIGIBILITY/set')).toBe(true);

      const anon = dbActors.anonymous();
      const gb = await h.query(CheckEligibility, anon, { countryCode: 'GB' });
      expect(gb.ok && gb.value.eligibility).toBe('eligible');
      const xx = await h.query(CheckEligibility, anon, { countryCode: 'ZZ' });
      expect(xx.ok && xx.value.eligibility).toBe('not_yet');
      expect(xx.ok && xx.value.listed).toBe(false);

      const list = await h.query(ListJurisdictionEligibility, anon, {});
      expect(list.ok && list.value.eligible.map((e) => e.countryCode)).toContain('GB');

      const reviewer = await staff(h, ['vetting_reviewer']);
      const refused = await h.command(SetJurisdictionEligibility, reviewer, { countryCode: 'FR', eligibility: 'eligible', waitlistAllowed: false, reasonCode: 'ELIGIBILITY/jurisdiction_set', reasoning: 'x' });
      expect(refused.ok).toBe(false);
    }));
});
