/** SQL for the candidate-features projection (14 §2.2 candidate_features): no direct identifiers. */
import type { DbTransaction } from '@pantheons/kernel';
import type { Level } from '../domain/matching';
import { sql } from './db';

export interface FeaturesRow {
  practitionerId: string;
  practitionerStatus: 'active' | 'closed';
  countryCode: string | null;
  timeZone: string | null;
  fields: { fieldId: string; subFieldIds: string[]; years: number | null; currentPractice: boolean; practiceSetting: string | null }[];
  verifiedCredentials: { credentialTypeId: string; jurisdiction: string; verifiedOn: string | null; method: string; expiresOn: string | null }[];
  languages: { language: string; proficiency: string }[];
  workAuthorisationCountries: string[];
  level: Level;
  qualificationBands: { qualificationId: string; band: string; issuedAt: string }[];
  trainedStandardIds: string[];
  calibratedStandardIds: string[];
  availableWeeklySeconds: number | null;
  committedWeeklySeconds: number;
  availableFromOn: string | null;
  privateMinimum: { amountMinor: string; currency: string; unit: 'hour' } | null;
  lookingForWorkPausedUntil: string | null;
  offerRestricted: boolean;
  restrictionReviewRef: string | null;
  protectedCategories: string[];
  protectedSteppedAwayUntil: string | null;
  declaredConflicts: { kind: 'lab_org' | 'sector'; ref: string }[];
  mfaEnrolled: boolean;
  isDeletionPending: boolean;
  admittedPanelIds: string[];
  firstAdmittedAt: string | null;
  lastOfferedAt: string | null;
  offersLast30d: number;
  idleSince: string | null;
  identityVerifiedOn: string | null;
  sourceVersions: Record<string, { as_of: string; ok: boolean; event_id?: string | null }>;
  refreshedAt: string;
}

type Raw = {
  practitioner_id: string; practitioner_status: 'active' | 'closed'; country_code: string | null; time_zone: string | null; fields: FeaturesRow['fields'];
  verified_credentials: FeaturesRow['verifiedCredentials']; languages: FeaturesRow['languages']; work_authorisation_countries: string[]; level: Level;
  qualification_bands: FeaturesRow['qualificationBands']; trained_standard_ids: string[]; calibrated_standard_ids: string[]; available_weekly_seconds: number | null;
  committed_weekly_seconds: number; available_from_on: string | null; private_min_rate_minor: string | null; private_min_currency: string | null;
  looking_for_work_paused_until: string | null; offer_restricted: boolean; restriction_review_ref: string | null; protected_categories: string[];
  protected_stepped_away_until: Date | null; declared_conflicts: FeaturesRow['declaredConflicts']; mfa_enrolled: boolean; is_deletion_pending: boolean;
  admitted_panel_ids: string[]; first_admitted_at: Date | null; last_offered_at: Date | null; offers_last_30d: number; idle_since: Date | null;
  source_versions: FeaturesRow['sourceVersions']; refreshed_at: Date;
};

const COLS = `practitioner_id, practitioner_status, country_code, time_zone, fields, verified_credentials, languages, work_authorisation_countries::text[],
  level, qualification_bands, trained_standard_ids::text[], calibrated_standard_ids::text[], available_weekly_seconds, committed_weekly_seconds,
  available_from_on::text, private_min_rate_minor::text, private_min_currency, looking_for_work_paused_until::text, offer_restricted, restriction_review_ref,
  protected_categories, protected_stepped_away_until, declared_conflicts, mfa_enrolled, is_deletion_pending, admitted_panel_ids::text[], first_admitted_at,
  last_offered_at, offers_last_30d, idle_since, source_versions, refreshed_at`;

function toRow(r: Raw): FeaturesRow {
  return {
    practitionerId: r.practitioner_id, practitionerStatus: r.practitioner_status, countryCode: r.country_code, timeZone: r.time_zone, fields: r.fields,
    verifiedCredentials: r.verified_credentials, languages: r.languages, workAuthorisationCountries: r.work_authorisation_countries, level: r.level,
    qualificationBands: r.qualification_bands, trainedStandardIds: r.trained_standard_ids, calibratedStandardIds: r.calibrated_standard_ids,
    availableWeeklySeconds: r.available_weekly_seconds, committedWeeklySeconds: r.committed_weekly_seconds, availableFromOn: r.available_from_on,
    privateMinimum: r.private_min_rate_minor !== null && r.private_min_currency !== null ? { amountMinor: r.private_min_rate_minor, currency: r.private_min_currency, unit: 'hour' } : null,
    lookingForWorkPausedUntil: r.looking_for_work_paused_until, offerRestricted: r.offer_restricted, restrictionReviewRef: r.restriction_review_ref,
    protectedCategories: r.protected_categories, protectedSteppedAwayUntil: r.protected_stepped_away_until?.toISOString() ?? null, declaredConflicts: r.declared_conflicts,
    mfaEnrolled: r.mfa_enrolled, isDeletionPending: r.is_deletion_pending, admittedPanelIds: r.admitted_panel_ids, firstAdmittedAt: r.first_admitted_at?.toISOString() ?? null,
    lastOfferedAt: r.last_offered_at?.toISOString() ?? null, offersLast30d: r.offers_last_30d, idleSince: r.idle_since?.toISOString() ?? null,
    identityVerifiedOn: (r.source_versions['profile'] as { identity_verified_on?: string | null } | undefined)?.identity_verified_on ?? null,
    sourceVersions: r.source_versions, refreshedAt: r.refreshed_at.toISOString(),
  };
}

export async function findFeatures(tx: DbTransaction, practitionerId: string): Promise<FeaturesRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.candidate_features where practitioner_id = $1`, [practitionerId]);
  return rows[0] ? toRow(rows[0]) : null;
}

/** Pool of a set of panels: features of practitioners admitted to any of them (the matching pool, §4.5.2). */
export async function poolFeatures(tx: DbTransaction, panelIds: readonly string[]): Promise<FeaturesRow[]> {
  const rows = await sql(tx).unsafe<Raw[]>(
    `select ${COLS} from staffing.candidate_features f where f.practitioner_id in
       (select m.practitioner_id from staffing.panel_memberships m where m.panel_id = any($1::uuid[]) and m.status = 'admitted')
     order by f.practitioner_id`,
    [panelIds as string[]],
  );
  return rows.map(toRow);
}

/** Own commitments (placements + open offers) and offer history: facts this module owns (§2.2). */
export async function ownFacts(tx: DbTransaction, practitionerId: string, now: string): Promise<{ committed: number; lastOfferedAt: string | null; offersLast30d: number; admittedPanelIds: string[]; firstAdmittedAt: string | null }> {
  const rows = await sql(tx)<{ committed: number; last_offered_at: Date | null; offers_30d: number; panels: string[]; first_admitted_at: Date | null }[]>`
    select (coalesce((select sum(p.expected_weekly_seconds) from staffing.placements p where p.practitioner_id = ${practitionerId} and p.status in ('onboarding','active','ending')), 0)
          + coalesce((select sum((r.terms #>> '{hours,expectedWeeklySeconds}')::int) from staffing.offers o
                        join staffing.offer_revisions r on r.offer_id = o.id and r.revision_no = o.current_revision_no
                       where o.practitioner_id = ${practitionerId} and o.status in ('sent','accepted')), 0))::int as committed,
           (select max(o.sent_at) from staffing.offers o where o.practitioner_id = ${practitionerId} and o.sent_at is not null) as last_offered_at,
           (select count(*)::int from staffing.offers o where o.practitioner_id = ${practitionerId} and o.sent_at >= ${now}::timestamptz - interval '30 days') as offers_30d,
           coalesce((select array_agg(m.panel_id::text order by m.panel_id) from staffing.panel_memberships m where m.practitioner_id = ${practitionerId} and m.status = 'admitted'), '{}') as panels,
           (select min(m.admitted_at) from staffing.panel_memberships m where m.practitioner_id = ${practitionerId}) as first_admitted_at`;
  const r = rows[0] as { committed: number; last_offered_at: Date | null; offers_30d: number; panels: string[]; first_admitted_at: Date | null };
  return { committed: r.committed, lastOfferedAt: r.last_offered_at?.toISOString() ?? null, offersLast30d: r.offers_30d, admittedPanelIds: r.panels, firstAdmittedAt: r.first_admitted_at?.toISOString() ?? null };
}

export async function upsertFeatures(w: DbTransaction, f: FeaturesRow): Promise<void> {
  const s = sql(w);
  await s`insert into staffing.candidate_features (practitioner_id, practitioner_status, country_code, time_zone, fields, verified_credentials, languages,
      work_authorisation_countries, level, qualification_bands, trained_standard_ids, calibrated_standard_ids, available_weekly_seconds, committed_weekly_seconds,
      available_from_on, private_min_rate_minor, private_min_currency, private_min_rate_unit, looking_for_work_paused_until, offer_restricted, restriction_review_ref,
      protected_categories, protected_stepped_away_until, declared_conflicts, mfa_enrolled, is_deletion_pending, admitted_panel_ids, first_admitted_at,
      last_offered_at, offers_last_30d, idle_since, source_versions, refreshed_at)
    values (${f.practitionerId}, ${f.practitionerStatus}, ${f.countryCode}, ${f.timeZone}, ${s.json(f.fields as never)}, ${s.json(f.verifiedCredentials as never)},
      ${s.json(f.languages as never)}, ${f.workAuthorisationCountries}::char(2)[], ${f.level}, ${s.json(f.qualificationBands as never)}, ${f.trainedStandardIds}::uuid[],
      ${f.calibratedStandardIds}::uuid[], ${f.availableWeeklySeconds}, ${f.committedWeeklySeconds}, ${f.availableFromOn}::date, ${f.privateMinimum?.amountMinor ?? null}::bigint,
      ${f.privateMinimum?.currency ?? null}, ${f.privateMinimum ? 'hour' : null}, ${f.lookingForWorkPausedUntil}::date, ${f.offerRestricted}, ${f.restrictionReviewRef},
      ${f.protectedCategories}::text[], ${f.protectedSteppedAwayUntil}::timestamptz, ${s.json(f.declaredConflicts as never)}, ${f.mfaEnrolled}, ${f.isDeletionPending},
      ${f.admittedPanelIds}::uuid[], ${f.firstAdmittedAt}::timestamptz, ${f.lastOfferedAt}::timestamptz, ${f.offersLast30d}, ${f.idleSince}::timestamptz,
      ${s.json(f.sourceVersions as never)}, ${f.refreshedAt})
    on conflict (practitioner_id) do update set
      practitioner_status = excluded.practitioner_status, country_code = excluded.country_code, time_zone = excluded.time_zone, fields = excluded.fields,
      verified_credentials = excluded.verified_credentials, languages = excluded.languages, work_authorisation_countries = excluded.work_authorisation_countries,
      level = excluded.level, qualification_bands = excluded.qualification_bands, trained_standard_ids = excluded.trained_standard_ids,
      calibrated_standard_ids = excluded.calibrated_standard_ids, available_weekly_seconds = excluded.available_weekly_seconds,
      committed_weekly_seconds = excluded.committed_weekly_seconds, available_from_on = excluded.available_from_on, private_min_rate_minor = excluded.private_min_rate_minor,
      private_min_currency = excluded.private_min_currency, private_min_rate_unit = excluded.private_min_rate_unit,
      looking_for_work_paused_until = excluded.looking_for_work_paused_until, offer_restricted = excluded.offer_restricted, restriction_review_ref = excluded.restriction_review_ref,
      protected_categories = excluded.protected_categories, protected_stepped_away_until = excluded.protected_stepped_away_until, declared_conflicts = excluded.declared_conflicts,
      mfa_enrolled = excluded.mfa_enrolled, is_deletion_pending = excluded.is_deletion_pending, admitted_panel_ids = excluded.admitted_panel_ids,
      first_admitted_at = excluded.first_admitted_at, last_offered_at = excluded.last_offered_at, offers_last_30d = excluded.offers_last_30d,
      idle_since = excluded.idle_since, source_versions = excluded.source_versions, refreshed_at = excluded.refreshed_at`;
}

export async function deleteFeatures(w: DbTransaction, practitionerId: string): Promise<void> {
  await sql(w)`delete from staffing.candidate_features where practitioner_id = ${practitionerId}`;
}

export async function practitionersToRebuild(tx: DbTransaction): Promise<string[]> {
  const rows = await sql(tx)<{ practitioner_id: string }[]>`
    select distinct practitioner_id from staffing.panel_memberships where status in ('admitted','waitlisted')
    union select practitioner_id from staffing.candidate_features order by 1`;
  return rows.map((r) => r.practitioner_id);
}

/** The caller's own row through the definer helper (practitioners have no table policy, 14 §6.2). */
export async function ownFeatures(tx: DbTransaction): Promise<FeaturesRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.own_candidate_features()`);
  return rows[0] ? toRow(rows[0]) : null;
}
