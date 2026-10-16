/** SQL for panels, intake settings, forecasts, expected waits and memberships (14 §2.2 supply tables). */
import type { DbTransaction } from '@pantheons/kernel';
import { isoDate, sql } from './db';

export interface PanelRow {
  id: string;
  fieldId: string;
  parentPanelId: string | null;
  slug: string;
  displayNameKey: string;
  intakeStatus: 'open' | 'waitlist_only' | 'closed';
  placesRemaining: number;
  currentIntakeSettingId: string | null;
  forecastStatus: 'current' | 'stale' | 'none';
  forecastAsOf: string | null;
  computedExpectedOn: string | null;
  publishedExpectedOn: string | null;
  isListed: boolean;
}

const PANEL_COLUMNS = `id, field_id, parent_panel_id, slug, display_name_key, intake_status, places_remaining,
  current_intake_setting_id, forecast_status, forecast_as_of, computed_expected_on::text, published_expected_on::text, is_listed`;

type RawPanel = {
  id: string; field_id: string; parent_panel_id: string | null; slug: string; display_name_key: string; intake_status: PanelRow['intakeStatus'];
  places_remaining: number; current_intake_setting_id: string | null; forecast_status: PanelRow['forecastStatus']; forecast_as_of: Date | null;
  computed_expected_on: string | null; published_expected_on: string | null; is_listed: boolean;
};

function toPanel(r: RawPanel): PanelRow {
  return {
    id: r.id, fieldId: r.field_id, parentPanelId: r.parent_panel_id, slug: r.slug, displayNameKey: r.display_name_key,
    intakeStatus: r.intake_status, placesRemaining: r.places_remaining, currentIntakeSettingId: r.current_intake_setting_id,
    forecastStatus: r.forecast_status, forecastAsOf: r.forecast_as_of?.toISOString() ?? null,
    computedExpectedOn: r.computed_expected_on, publishedExpectedOn: r.published_expected_on, isListed: r.is_listed,
  };
}

export async function findPanel(tx: DbTransaction, id: string, lock = false): Promise<PanelRow | null> {
  const rows = await sql(tx).unsafe<RawPanel[]>(`select ${PANEL_COLUMNS} from staffing.panels where id = $1${lock ? ' for update' : ''}`, [id]);
  return rows[0] ? toPanel(rows[0]) : null;
}

export async function findPanelBySlug(tx: DbTransaction, slug: string): Promise<PanelRow | null> {
  const rows = await sql(tx).unsafe<RawPanel[]>(`select ${PANEL_COLUMNS} from staffing.panels where slug = $1`, [slug]);
  return rows[0] ? toPanel(rows[0]) : null;
}

/** Anon-safe lookup for the waitlist form (14 §6.2 panels__select__public): only the columns anon may read. */
export async function findListedPanelBySlug(tx: DbTransaction, slug: string): Promise<{ id: string; isListed: boolean } | null> {
  const rows = await sql(tx)<{ id: string; is_listed: boolean }[]>`select id, is_listed from staffing.panels where slug = ${slug}`;
  return rows[0] ? { id: rows[0].id, isListed: rows[0].is_listed } : null;
}

export async function findPanelByField(tx: DbTransaction, fieldId: string): Promise<PanelRow | null> {
  const rows = await sql(tx).unsafe<RawPanel[]>(`select ${PANEL_COLUMNS} from staffing.panels where field_id = $1`, [fieldId]);
  return rows[0] ? toPanel(rows[0]) : null;
}

/** The as-of time of the panel's published expected wait (`published_expected_as_of`); null when none is published. */
export async function publishedExpectedAsOf(tx: DbTransaction, panelId: string): Promise<string | null> {
  const rows = await sql(tx)<{ at: Date | null }[]>`select published_expected_as_of as at from staffing.panels where id = ${panelId}`;
  return rows[0]?.at?.toISOString() ?? null;
}

export async function listPanels(tx: DbTransaction): Promise<PanelRow[]> {
  const rows = await sql(tx).unsafe<RawPanel[]>(`select ${PANEL_COLUMNS} from staffing.panels order by slug`);
  return rows.map(toPanel);
}

export async function insertPanel(w: DbTransaction, p: { fieldId: string; parentPanelId: string | null; slug: string; displayNameKey: string; isListed: boolean }): Promise<string | null> {
  const rows = await sql(w)<{ id: string }[]>`
    insert into staffing.panels (field_id, parent_panel_id, slug, display_name_key, is_listed)
    values (${p.fieldId}, ${p.parentPanelId}, ${p.slug}, ${p.displayNameKey}, ${p.isListed})
    on conflict do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function nextIntakeVersion(tx: DbTransaction, panelId: string): Promise<number> {
  const rows = await sql(tx)<{ v: number }[]>`select coalesce(max(version_no), 0)::int + 1 as v from staffing.intake_settings where panel_id = ${panelId}`;
  return rows[0]?.v ?? 1;
}

export async function insertIntakeSetting(w: DbTransaction, s: {
  panelId: string; versionNo: number; intakeStatus: string; placesRecommended: number; placesSet: number; idlePractitionersN: number;
  idleOverrideReason: string | null; waitlistOrderRule: string; forecastIdBasis: string | null; reasonSha256: string; actorId: string;
  secondApproverId: string | null; decisionRecordId: string; effectiveAt: string;
}): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`
    insert into staffing.intake_settings (panel_id, version_no, intake_status, places_recommended, places_set, idle_practitioners_n,
      idle_override_reason, waitlist_order_rule, forecast_id_basis, reason_sha256, actor_id, second_approver_id, decision_record_id, effective_at)
    values (${s.panelId}, ${s.versionNo}, ${s.intakeStatus}, ${s.placesRecommended}, ${s.placesSet}, ${s.idlePractitionersN},
      ${s.idleOverrideReason}, ${s.waitlistOrderRule}, ${s.forecastIdBasis}, ${s.reasonSha256}, ${s.actorId}, ${s.secondApproverId},
      ${s.decisionRecordId}, ${s.effectiveAt})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function currentIntakeSetting(tx: DbTransaction, panelId: string): Promise<{ id: string; waitlistOrderRule: 'first_come' | 'sub_field_need'; placesSet: number; effectiveAt: string; decisionRecordId: string } | null> {
  const rows = await sql(tx)<{ id: string; waitlist_order_rule: 'first_come' | 'sub_field_need'; places_set: number; effective_at: Date; decision_record_id: string }[]>`
    select i.id, i.waitlist_order_rule, i.places_set, i.effective_at, i.decision_record_id
      from staffing.intake_settings i where i.panel_id = ${panelId} order by i.version_no desc limit 1`;
  const r = rows[0];
  return r ? { id: r.id, waitlistOrderRule: r.waitlist_order_rule, placesSet: r.places_set, effectiveAt: r.effective_at.toISOString(), decisionRecordId: r.decision_record_id } : null;
}

export async function setPanelIntake(w: DbTransaction, panelId: string, status: string, placesRemaining: number, settingId: string | null): Promise<void> {
  await sql(w)`update staffing.panels set intake_status = ${status}, places_remaining = ${placesRemaining},
    current_intake_setting_id = coalesce(${settingId}::uuid, current_intake_setting_id) where id = ${panelId}`;
}

export async function setForecastStatus(w: DbTransaction, panelId: string, status: 'current' | 'stale' | 'none', asOf: string | null, computedExpectedOn: string | null): Promise<void> {
  await sql(w)`update staffing.panels set forecast_status = ${status}, forecast_as_of = coalesce(${asOf}::timestamptz, forecast_as_of),
    computed_expected_on = ${computedExpectedOn}::date,
    published_expected_on = case when published_expected_on is null or ${computedExpectedOn}::date is null then published_expected_on
                                 else greatest(published_expected_on, ${computedExpectedOn}::date) end
    where id = ${panelId}`;
}

/** `staffing.claim_panel_place`: one place under a row lock, the last place flips intake to waitlist_only (X9). */
export async function claimPlace(w: DbTransaction, panelId: string): Promise<boolean> {
  const rows = await sql(w)<{ ok: boolean }[]>`select staffing.claim_panel_place(${panelId}) as ok`;
  return rows[0]?.ok === true;
}

export async function insertForecastRows(w: DbTransaction, runId: string, panelId: string, method: string, rows: readonly {
  weekOn: string; horizonWeek: number; signedSowSeconds: number; pipelineWeightedSeconds: number; capacitySeconds: number;
  availabilityFactorBps: number; medianWeeklySecondsPerActive: number | null; newPlacesForecast: number;
}[]): Promise<void> {
  const s = sql(w);
  for (const r of rows) {
    await s`insert into staffing.demand_forecasts (forecast_run_id, panel_id, week_on, horizon_week, signed_sow_seconds, pipeline_weighted_seconds,
      capacity_seconds, availability_factor_bps, median_weekly_seconds_per_active, new_places_forecast, method_version)
      values (${runId}, ${panelId}, ${r.weekOn}, ${r.horizonWeek}, ${r.signedSowSeconds}, ${r.pipelineWeightedSeconds}, ${r.capacitySeconds},
        ${r.availabilityFactorBps}, ${r.medianWeeklySecondsPerActive}, ${r.newPlacesForecast}, ${method})
      on conflict (forecast_run_id, panel_id, week_on) do nothing`;
  }
}

/** The latest forecast run of a panel, as the cumulative places series the waits are computed from. */
export async function latestForecast(tx: DbTransaction, panelId: string): Promise<{ runId: string; weeks: { weekOn: string; horizonWeek: number; newPlacesForecast: number; signedSowSeconds: number; pipelineWeightedSeconds: number; capacitySeconds: number; actualWorkedSeconds: number | null }[] } | null> {
  const rows = await sql(tx)<{ forecast_run_id: string; week_on: string; horizon_week: number; new_places_forecast: number; signed_sow_seconds: string; pipeline_weighted_seconds: string; capacity_seconds: string; actual_worked_seconds: string | null }[]>`
    select f.forecast_run_id, f.week_on::text, f.horizon_week, f.new_places_forecast, f.signed_sow_seconds::text, f.pipeline_weighted_seconds::text,
           f.capacity_seconds::text, f.actual_worked_seconds::text
      from staffing.demand_forecasts f
     where f.panel_id = ${panelId}
       and f.forecast_run_id = (select f2.forecast_run_id from staffing.demand_forecasts f2 where f2.panel_id = ${panelId} order by f2.recorded_at desc limit 1)
     order by f.week_on`;
  if (rows.length === 0) return null;
  return {
    runId: (rows[0] as { forecast_run_id: string }).forecast_run_id,
    weeks: rows.map((r) => ({
      weekOn: r.week_on, horizonWeek: r.horizon_week, newPlacesForecast: r.new_places_forecast, signedSowSeconds: Number(r.signed_sow_seconds),
      pipelineWeightedSeconds: Number(r.pipeline_weighted_seconds), capacitySeconds: Number(r.capacity_seconds),
      actualWorkedSeconds: r.actual_worked_seconds === null ? null : Number(r.actual_worked_seconds),
    })),
  };
}

export async function insertWaitPublication(w: DbTransaction, p: { panelId: string; computed: string | null; published: string | null; horizonWeeks: number; reasonSha256: string | null; actorKind: 'staff' | 'system'; decisionRecordId: string | null }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`
    insert into staffing.expected_wait_publications (panel_id, computed_expected_on, published_expected_on, horizon_weeks, reason_sha256, actor_kind, decision_record_id)
    values (${p.panelId}, ${p.computed}::date, ${p.published}::date, ${p.horizonWeeks}, ${p.reasonSha256}, ${p.actorKind}, ${p.decisionRecordId}) returning id`;
  await sql(w)`update staffing.panels set computed_expected_on = ${p.computed}::date, published_expected_on = ${p.published}::date,
    published_expected_as_of = now() where id = ${p.panelId}`;
  return (rows[0] as { id: string }).id;
}

export async function lastPublication(tx: DbTransaction, panelId: string): Promise<{ computed: string | null; published: string | null } | null> {
  const rows = await sql(tx)<{ computed_expected_on: string | null; published_expected_on: string | null }[]>`
    select computed_expected_on::text, published_expected_on::text from staffing.expected_wait_publications
     where panel_id = ${panelId} order by recorded_at desc limit 1`;
  const r = rows[0];
  return r ? { computed: r.computed_expected_on, published: r.published_expected_on } : null;
}

// ---- memberships ------------------------------------------------------------------------------------------------

export interface MembershipRow {
  id: string; panelId: string; practitionerId: string; status: 'admitted' | 'waitlisted' | 'inactive'; waitlistedAt: string | null;
  waitlistPosition: number | null; waitlistSubFieldIds: string[]; expectedAdmissionOn: string | null; expectedAdmissionNotifiedOn: string | null;
  admittedAt: string | null; decisionRecordId: string;
}

const MEMBERSHIP_COLUMNS = `id, panel_id, practitioner_id, status, waitlisted_at, waitlist_position, waitlist_sub_field_ids, expected_admission_on::text,
  expected_admission_notified_on::text, admitted_at, decision_record_id`;

type RawMembership = {
  id: string; panel_id: string; practitioner_id: string; status: MembershipRow['status']; waitlisted_at: Date | null; waitlist_position: number | null;
  waitlist_sub_field_ids: string[]; expected_admission_on: string | null; expected_admission_notified_on: string | null; admitted_at: Date | null; decision_record_id: string;
};

function toMembership(r: RawMembership): MembershipRow {
  return {
    id: r.id, panelId: r.panel_id, practitionerId: r.practitioner_id, status: r.status, waitlistedAt: r.waitlisted_at?.toISOString() ?? null,
    waitlistPosition: r.waitlist_position, waitlistSubFieldIds: r.waitlist_sub_field_ids, expectedAdmissionOn: r.expected_admission_on,
    expectedAdmissionNotifiedOn: r.expected_admission_notified_on, admittedAt: r.admitted_at?.toISOString() ?? null, decisionRecordId: r.decision_record_id,
  };
}

export async function findMembership(tx: DbTransaction, panelId: string, practitionerId: string): Promise<MembershipRow | null> {
  const rows = await sql(tx).unsafe<RawMembership[]>(`select ${MEMBERSHIP_COLUMNS} from staffing.panel_memberships where panel_id = $1 and practitioner_id = $2`, [panelId, practitionerId]);
  return rows[0] ? toMembership(rows[0]) : null;
}

export async function membershipsOf(tx: DbTransaction, practitionerId: string): Promise<MembershipRow[]> {
  const rows = await sql(tx).unsafe<RawMembership[]>(`select ${MEMBERSHIP_COLUMNS} from staffing.panel_memberships where practitioner_id = $1 order by created_at`, [practitionerId]);
  return rows.map(toMembership);
}

export async function waitlistedMembers(tx: DbTransaction, panelId: string): Promise<MembershipRow[]> {
  const rows = await sql(tx).unsafe<RawMembership[]>(
    `select ${MEMBERSHIP_COLUMNS} from staffing.panel_memberships where panel_id = $1 and status = 'waitlisted' order by waitlist_position nulls last, waitlisted_at`,
    [panelId],
  );
  return rows.map(toMembership);
}

export async function insertMembership(w: DbTransaction, m: {
  panelId: string; practitionerId: string; status: 'admitted' | 'waitlisted'; vettingDecisionId: string; applicationId: string;
  waitlistPosition: number | null; expectedAdmissionOn: string | null; decisionRecordId: string; at: string;
}): Promise<string | null> {
  const rows = await sql(w)<{ id: string }[]>`
    insert into staffing.panel_memberships (panel_id, practitioner_id, status, vetting_decision_id, application_id, waitlisted_at, waitlist_position,
      expected_admission_on, expected_admission_notified_on, admitted_at, decision_record_id)
    values (${m.panelId}, ${m.practitionerId}, ${m.status}, ${m.vettingDecisionId}, ${m.applicationId},
      ${m.status === 'waitlisted' ? m.at : null}::timestamptz, ${m.waitlistPosition}, ${m.expectedAdmissionOn}::date, ${m.expectedAdmissionOn}::date,
      ${m.status === 'admitted' ? m.at : null}::timestamptz, ${m.decisionRecordId})
    on conflict (panel_id, practitioner_id) do nothing returning id`;
  return rows[0]?.id ?? null;
}

/** RejoinPanel (§3.2): an inactive membership comes back from a new vetting decision. */
export async function rejoinMembership(w: DbTransaction, id: string, m: { status: 'admitted' | 'waitlisted'; vettingDecisionId: string; applicationId: string; waitlistPosition: number | null; expectedAdmissionOn: string | null; decisionRecordId: string; at: string }): Promise<void> {
  await sql(w)`update staffing.panel_memberships set status = ${m.status}, vetting_decision_id = ${m.vettingDecisionId}, application_id = ${m.applicationId},
    waitlisted_at = ${m.status === 'waitlisted' ? m.at : null}::timestamptz, waitlist_position = ${m.waitlistPosition},
    expected_admission_on = ${m.expectedAdmissionOn}::date, expected_admission_notified_on = ${m.expectedAdmissionOn}::date,
    admitted_at = ${m.status === 'admitted' ? m.at : null}::timestamptz, inactive_reason = null, decision_record_id = ${m.decisionRecordId}
    where id = ${id} and status = 'inactive'`;
}

export async function admitMember(w: DbTransaction, id: string, at: string, decisionRecordId: string): Promise<boolean> {
  const rows = await sql(w)`update staffing.panel_memberships set status = 'admitted', admitted_at = ${at}, waitlist_position = null, decision_record_id = ${decisionRecordId}
    where id = ${id} and status = 'waitlisted' returning id`;
  return rows.length === 1;
}

export async function leaveMembership(w: DbTransaction, id: string, reason: 'practitioner_left' | 'account_closed', decisionRecordId: string): Promise<boolean> {
  const rows = await sql(w)`update staffing.panel_memberships set status = 'inactive', inactive_reason = ${reason}, waitlist_position = null, decision_record_id = ${decisionRecordId}
    where id = ${id} and status in ('admitted','waitlisted') returning id`;
  return rows.length === 1;
}

export async function setWaitlistPosition(w: DbTransaction, id: string, position: number, expectedOn: string | null): Promise<void> {
  await sql(w)`update staffing.panel_memberships set waitlist_position = ${position}, expected_admission_on = ${expectedOn}::date where id = ${id} and status = 'waitlisted'`;
}

export async function markSlipNotified(w: DbTransaction, id: string, toldOn: string | null): Promise<void> {
  await sql(w)`update staffing.panel_memberships set expected_admission_notified_on = ${toldOn}::date where id = ${id}`;
}

export async function admissionsSince(tx: DbTransaction, panelId: string, since: string): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select count(*)::int as n from staffing.panel_memberships where panel_id = ${panelId} and admitted_at >= ${since}`;
  return rows[0]?.n ?? 0;
}

/** Admitted practitioners with free capacity and no offer for `idleDays` (A-05 idle check, F1). */
export async function idleCount(tx: DbTransaction, panelId: string, idleDays: number): Promise<number> {
  // candidate_features is system-and-writer only (14 §6.2); the count comes from a permission-checked definer.
  const rows = await sql(tx)<{ n: number }[]>`select staffing.panel_idle_count(${panelId}::uuid, ${idleDays}) as n`;
  return rows[0]?.n ?? 0;
}

export async function memberCounts(tx: DbTransaction, panelId: string): Promise<{ admitted: number; waitlisted: number; neverOffered: number }> {
  const rows = await sql(tx)<{ admitted: number; waitlisted: number; never_offered: number }[]>`
    select count(*) filter (where m.status = 'admitted')::int as admitted, count(*) filter (where m.status = 'waitlisted')::int as waitlisted,
           count(*) filter (where m.status = 'admitted' and not exists (select 1 from staffing.offers o where o.practitioner_id = m.practitioner_id and o.status <> 'draft'))::int as never_offered
      from staffing.panel_memberships m where m.panel_id = ${panelId}`;
  const r = rows[0];
  return { admitted: r?.admitted ?? 0, waitlisted: r?.waitlisted ?? 0, neverOffered: r?.never_offered ?? 0 };
}

export { isoDate };

/** Admitted members' declared capacity for the forecast (C(w), §4.2). */
export async function memberCapacities(tx: DbTransaction, panelId: string): Promise<{ practitionerId: string; declaredWeeklySeconds: number; availableFromOn: string | null; pausedUntil: string | null }[]> {
  const rows = await sql(tx)<{ practitioner_id: string; available_weekly_seconds: number | null; available_from_on: string | null; looking_for_work_paused_until: string | null }[]>`
    select m.practitioner_id, f.available_weekly_seconds, f.available_from_on::text, f.looking_for_work_paused_until::text
      from staffing.panel_memberships m
      join staffing.candidate_features f on f.practitioner_id = m.practitioner_id and f.practitioner_status = 'active'
     where m.panel_id = ${panelId} and m.status = 'admitted'`;
  return rows.map((r) => ({ practitionerId: r.practitioner_id, declaredWeeklySeconds: r.available_weekly_seconds ?? 0, availableFromOn: r.available_from_on, pausedUntil: r.looking_for_work_paused_until }));
}

/** Trailing 12-week weekly departure rate in bps of admitted members (A(w), §4.2). */
export async function weeklyDepartureRateBps(tx: DbTransaction, panelId: string, now: string): Promise<number> {
  const rows = await sql(tx)<{ left_n: number; admitted_n: number }[]>`
    select count(*) filter (where m.status = 'inactive' and m.updated_at >= ${now}::timestamptz - interval '84 days')::int as left_n,
           greatest(count(*) filter (where m.status in ('admitted','inactive')), 1)::int as admitted_n
      from staffing.panel_memberships m where m.panel_id = ${panelId}`;
  const r = rows[0];
  if (!r) return 0;
  return Math.floor((r.left_n * 10_000) / (r.admitted_n * 12));
}

export async function engagementsOfField(tx: DbTransaction, fieldId: string): Promise<Set<string>> {
  const rows = await sql(tx)<{ engagement_id: string }[]>`select distinct engagement_id from staffing.placements where field_id = ${fieldId}`;
  return new Set(rows.map((r) => r.engagement_id));
}
