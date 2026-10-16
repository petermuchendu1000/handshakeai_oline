/** SQL for engagements, listings, notices and acknowledgements (13 §2.2, §3.13–§3.15). The terms lock is the trigger's. */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { EngagementStatus, NoticeType } from '../domain/enums';
import { b, iso, isoReq, sqlOf } from './sql';

export interface EngagementRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly projectId: string;
  readonly title: string;
  readonly summary: string;
  readonly status: EngagementStatus;
  readonly briefTypeCodes: string[];
  readonly requirements: Record<string, unknown>;
  readonly standardId: string;
  readonly workflowId: string | null;
  readonly rateCardId: string;
  readonly rateMethodVersionId: string;
  readonly rateMinor: bigint;
  readonly rateUnit: string;
  readonly currency: string;
  readonly hoursPerWeekMin: number;
  readonly hoursPerWeekMax: number;
  readonly expectedLengthDays: number;
  readonly expectedStartOn: string;
  readonly expectedEndOn: string;
  readonly timeZone: string;
  readonly noticeDays: number;
  readonly monitoringPolicy: 'output_only' | 'proctored_disclosed';
  readonly proctoringScope: string | null;
  readonly sectorLabel: string;
  readonly clientNameShown: boolean;
  readonly eligibleCountryCodes: string[];
  readonly workAuthorisationRequired: boolean;
  readonly visaSponsorshipOffered: boolean;
  readonly placesCount: number | null;
  readonly closesOn: string | null;
  readonly isProtected: boolean;
  readonly protectedCategories: string[];
  readonly protectedPremiumBps: number | null;
  readonly predecessorEngagementId: string | null;
  readonly paysLessThanPredecessor: boolean;
  readonly windDownBilling: 'absorbed' | 'billed_at_cost';
  readonly openedAt: Instant | null;
  readonly closedAt: Instant | null;
  readonly endedAt: Instant | null;
  readonly closeReason: string | null;
  readonly lockVersion: number;
}

const ECOLS = `id, lab_org_id, project_id, title, summary, status, brief_type_codes, requirements, standard_id, workflow_id, rate_card_id, rate_method_version_id,
  rate_minor, rate_unit, currency, hours_per_week_min, hours_per_week_max, expected_length_days, expected_start_on::text as expected_start_on,
  expected_end_on::text as expected_end_on, time_zone, notice_days, monitoring_policy, proctoring_scope, sector_label, client_name_shown,
  eligible_country_codes::text[] as eligible_country_codes, work_authorisation_required, visa_sponsorship_offered, places_count, closes_on::text as closes_on,
  is_protected, protected_categories, protected_premium_bps, predecessor_engagement_id, pays_less_than_predecessor, wind_down_billing, opened_at, closed_at,
  ended_at, close_reason, lock_version`;

interface EngDb {
  id: string; lab_org_id: string; project_id: string; title: string; summary: string; status: EngagementStatus; brief_type_codes: string[]; requirements: Record<string, unknown>;
  standard_id: string; workflow_id: string | null; rate_card_id: string; rate_method_version_id: string; rate_minor: bigint; rate_unit: string; currency: string;
  hours_per_week_min: number; hours_per_week_max: number; expected_length_days: number; expected_start_on: string; expected_end_on: string; time_zone: string; notice_days: number;
  monitoring_policy: EngagementRow['monitoringPolicy']; proctoring_scope: string | null; sector_label: string; client_name_shown: boolean; eligible_country_codes: string[];
  work_authorisation_required: boolean; visa_sponsorship_offered: boolean; places_count: number | null; closes_on: string | null; is_protected: boolean; protected_categories: string[];
  protected_premium_bps: number | null; predecessor_engagement_id: string | null; pays_less_than_predecessor: boolean; wind_down_billing: EngagementRow['windDownBilling'];
  opened_at: Date | null; closed_at: Date | null; ended_at: Date | null; close_reason: string | null; lock_version: number;
}

const toEng = (r: EngDb): EngagementRow => ({
  id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, title: r.title, summary: r.summary, status: r.status, briefTypeCodes: r.brief_type_codes, requirements: r.requirements,
  standardId: r.standard_id, workflowId: r.workflow_id, rateCardId: r.rate_card_id, rateMethodVersionId: r.rate_method_version_id, rateMinor: r.rate_minor, rateUnit: r.rate_unit,
  currency: r.currency, hoursPerWeekMin: r.hours_per_week_min, hoursPerWeekMax: r.hours_per_week_max, expectedLengthDays: r.expected_length_days, expectedStartOn: r.expected_start_on,
  expectedEndOn: r.expected_end_on, timeZone: r.time_zone, noticeDays: r.notice_days, monitoringPolicy: r.monitoring_policy, proctoringScope: r.proctoring_scope,
  sectorLabel: r.sector_label, clientNameShown: r.client_name_shown, eligibleCountryCodes: r.eligible_country_codes, workAuthorisationRequired: r.work_authorisation_required,
  visaSponsorshipOffered: r.visa_sponsorship_offered, placesCount: r.places_count, closesOn: r.closes_on, isProtected: r.is_protected, protectedCategories: r.protected_categories,
  protectedPremiumBps: r.protected_premium_bps, predecessorEngagementId: r.predecessor_engagement_id, paysLessThanPredecessor: r.pays_less_than_predecessor,
  windDownBilling: r.wind_down_billing, openedAt: iso(r.opened_at), closedAt: iso(r.closed_at), endedAt: iso(r.ended_at), closeReason: r.close_reason, lockVersion: r.lock_version,
});

export async function getEngagement(tx: DbTransaction, engagementId: string): Promise<EngagementRow | null> {
  const rows = await sqlOf(tx).unsafe<EngDb[]>(`select ${ECOLS} from labs.engagements where id = $1`, [engagementId]);
  return rows[0] ? toEng(rows[0]) : null;
}

export async function listEngagementsForProject(tx: DbTransaction, projectId: string): Promise<EngagementRow[]> {
  const rows = await sqlOf(tx).unsafe<EngDb[]>(`select ${ECOLS} from labs.engagements where project_id = $1 order by created_at`, [projectId]);
  return rows.map(toEng);
}

export async function engagementsDueToClose(tx: DbTransaction, limit: number): Promise<{ id: string; closesOn: string }[]> {
  return sqlOf(tx)<{ id: string; closesOn: string }[]>`
    select id, closes_on::text as "closesOn" from labs.engagements
     where status = 'open' and closes_on is not null and closes_on < (now() at time zone time_zone)::date
     order by closes_on limit ${limit}`;
}

export interface EngagementWrite {
  readonly labOrgId: string; readonly projectId: string; readonly title: string; readonly summary: string; readonly briefTypeCodes: readonly string[];
  readonly requirements: unknown; readonly standardId: string; readonly workflowId: string | null; readonly rateCardId: string; readonly rateMethodVersionId: string;
  readonly rateMinor: bigint; readonly rateUnit: string; readonly currency: string; readonly hoursPerWeekMin: number; readonly hoursPerWeekMax: number;
  readonly expectedLengthDays: number; readonly expectedStartOn: string; readonly expectedEndOn: string; readonly timeZone: string; readonly noticeDays: number;
  readonly monitoringPolicy: string; readonly proctoringScope: string | null; readonly sectorLabel: string; readonly clientNameShown: boolean;
  readonly eligibleCountryCodes: readonly string[]; readonly workAuthorisationRequired: boolean; readonly visaSponsorshipOffered: boolean; readonly placesCount: number | null;
  readonly closesOn: string | null; readonly isProtected: boolean; readonly protectedCategories: readonly string[]; readonly protectedPremiumBps: number | null;
  readonly predecessorEngagementId: string | null; readonly paysLessThanPredecessor: boolean; readonly windDownBilling: string;
}

export async function insertEngagement(tx: DbTransaction, e: EngagementWrite): Promise<string> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string }[]>`
    insert into labs.engagements (lab_org_id, project_id, title, summary, brief_type_codes, requirements, standard_id, workflow_id, rate_card_id, rate_method_version_id,
      rate_minor, rate_unit, currency, hours_per_week_min, hours_per_week_max, expected_length_days, expected_start_on, expected_end_on, time_zone, notice_days,
      monitoring_policy, proctoring_scope, sector_label, client_name_shown, eligible_country_codes, work_authorisation_required, visa_sponsorship_offered,
      places_count, closes_on, is_protected, protected_categories, protected_premium_bps, predecessor_engagement_id, pays_less_than_predecessor, wind_down_billing)
    values (${e.labOrgId}, ${e.projectId}, ${e.title}, ${e.summary}, ${e.briefTypeCodes as string[]}::text[], ${sql.json(e.requirements as never)}, ${e.standardId},
      ${e.workflowId}, ${e.rateCardId}, ${e.rateMethodVersionId}, ${b(e.rateMinor)}, ${e.rateUnit}, ${e.currency}, ${e.hoursPerWeekMin}, ${e.hoursPerWeekMax},
      ${e.expectedLengthDays}, ${e.expectedStartOn}::date, ${e.expectedEndOn}::date, ${e.timeZone}, ${e.noticeDays}, ${e.monitoringPolicy}, ${e.proctoringScope},
      ${e.sectorLabel}, ${e.clientNameShown}, ${e.eligibleCountryCodes as string[]}::char(2)[], ${e.workAuthorisationRequired}, ${e.visaSponsorshipOffered},
      ${e.placesCount}, ${e.closesOn}::date, ${e.isProtected}, ${e.protectedCategories as string[]}::text[], ${e.protectedPremiumBps}, ${e.predecessorEngagementId},
      ${e.paysLessThanPredecessor}, ${e.windDownBilling})
    returning id`;
  return (rows[0] as { id: string }).id;
}

/** DefineEngagement on an existing draft (terms are editable only while `draft`; optimistic on lock_version). */
export async function updateEngagementDraft(tx: DbTransaction, id: string, lockVersion: number, e: EngagementWrite): Promise<number | null> {
  const sql = sqlOf(tx);
  const rows = await sql<{ lock_version: number }[]>`
    update labs.engagements set title = ${e.title}, summary = ${e.summary}, brief_type_codes = ${e.briefTypeCodes as string[]}::text[],
      requirements = ${sql.json(e.requirements as never)}, standard_id = ${e.standardId}, workflow_id = ${e.workflowId}, rate_card_id = ${e.rateCardId},
      rate_method_version_id = ${e.rateMethodVersionId}, rate_minor = ${b(e.rateMinor)}, rate_unit = ${e.rateUnit}, currency = ${e.currency},
      hours_per_week_min = ${e.hoursPerWeekMin}, hours_per_week_max = ${e.hoursPerWeekMax}, expected_length_days = ${e.expectedLengthDays},
      expected_start_on = ${e.expectedStartOn}::date, expected_end_on = ${e.expectedEndOn}::date, time_zone = ${e.timeZone}, notice_days = ${e.noticeDays},
      monitoring_policy = ${e.monitoringPolicy}, proctoring_scope = ${e.proctoringScope}, sector_label = ${e.sectorLabel}, client_name_shown = ${e.clientNameShown},
      eligible_country_codes = ${e.eligibleCountryCodes as string[]}::char(2)[], work_authorisation_required = ${e.workAuthorisationRequired},
      visa_sponsorship_offered = ${e.visaSponsorshipOffered}, places_count = ${e.placesCount}, closes_on = ${e.closesOn}::date, is_protected = ${e.isProtected},
      protected_categories = ${e.protectedCategories as string[]}::text[], protected_premium_bps = ${e.protectedPremiumBps},
      predecessor_engagement_id = ${e.predecessorEngagementId}, pays_less_than_predecessor = ${e.paysLessThanPredecessor}, wind_down_billing = ${e.windDownBilling},
      lock_version = lock_version + 1
     where id = ${id} and status = 'draft' and lock_version = ${lockVersion} and close_reason is null
    returning lock_version`;
  return rows[0]?.lock_version ?? null;
}

export async function setEngagementStatus(tx: DbTransaction, id: string, expected: readonly EngagementStatus[], to: EngagementStatus, closeReason: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.engagements
       set status = ${to},
           opened_at = case when ${to} = 'open' then coalesce(opened_at, now()) else opened_at end,
           closed_at = case when ${to} = 'closed' then now() else closed_at end,
           close_reason = case when ${to} = 'closed' then ${closeReason} when ${to} = 'open' then null else close_reason end,
           ended_at = case when ${to} = 'ended' then now() else ended_at end,
           lock_version = lock_version + 1
     where id = ${id} and status = any(${expected as string[]}::text[]) returning id`;
  return rows.length === 1;
}

/** DiscardEngagement: a never-opened draft keeps its row with the staff close reason (13 §3.13). */
export async function discardEngagement(tx: DbTransaction, id: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.engagements set close_reason = 'staff_decision', lock_version = lock_version + 1
                                where id = ${id} and status = 'draft' and opened_at is null and close_reason is null returning id`;
  return rows.length === 1;
}

export async function raiseRate(tx: DbTransaction, id: string, fromRate: bigint, toRate: bigint): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.engagements set rate_minor = ${b(toRate)}, lock_version = lock_version + 1
                                where id = ${id} and rate_minor = ${b(fromRate)} and status in ('open','closed') returning id`;
  return rows.length === 1;
}

export async function extendEndDate(tx: DbTransaction, id: string, newEndOn: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.engagements set expected_end_on = ${newEndOn}::date,
      expected_length_days = (${newEndOn}::date - expected_start_on), lock_version = lock_version + 1
     where id = ${id} and expected_end_on < ${newEndOn}::date returning id`;
  return rows.length === 1;
}

// listings -------------------------------------------------------------------------------------------------------------
export interface ListingRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly engagementId: string;
  readonly slug: string;
  readonly status: 'unpublished' | 'live' | 'closed' | 'archived';
  readonly description: Record<string, string>;
  readonly contractSummary: unknown;
  readonly isIndexable: boolean;
  readonly showPlacesCount: boolean;
  readonly publishedAt: Instant | null;
  readonly closedAt: Instant | null;
  readonly lockVersion: number;
}

export async function getListingForEngagement(tx: DbTransaction, engagementId: string): Promise<ListingRow | null> {
  const rows = await sqlOf(tx)<{ id: string; lab_org_id: string; engagement_id: string; slug: string; status: ListingRow['status']; description: Record<string, string>; contract_summary: unknown; is_indexable: boolean; show_places_count: boolean; published_at: Date | null; closed_at: Date | null; lock_version: number }[]>`
    select id, lab_org_id, engagement_id, slug, status, description, contract_summary, is_indexable, show_places_count, published_at, closed_at, lock_version
      from labs.engagement_listings where engagement_id = ${engagementId}`;
  const r = rows[0];
  return r ? { id: r.id, labOrgId: r.lab_org_id, engagementId: r.engagement_id, slug: r.slug, status: r.status, description: r.description, contractSummary: r.contract_summary, isIndexable: r.is_indexable, showPlacesCount: r.show_places_count, publishedAt: iso(r.published_at), closedAt: iso(r.closed_at), lockVersion: r.lock_version } : null;
}

export async function insertListing(tx: DbTransaction, l: { labOrgId: string; engagementId: string; slug: string; description: unknown; contractSummary: unknown; isIndexable: boolean; showPlacesCount: boolean }): Promise<string> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string }[]>`
    insert into labs.engagement_listings (lab_org_id, engagement_id, slug, description, contract_summary, is_indexable, show_places_count)
    values (${l.labOrgId}, ${l.engagementId}, ${l.slug}, ${sql.json(l.description as never)}, ${sql.json(l.contractSummary as never)}, ${l.isIndexable}, ${l.showPlacesCount})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function updateListing(tx: DbTransaction, engagementId: string, lockVersion: number | null, l: { slug?: string; description?: unknown; contractSummary?: unknown; isIndexable?: boolean; showPlacesCount?: boolean }): Promise<boolean> {
  const sql = sqlOf(tx);
  const rows = await sql`
    update labs.engagement_listings set
      slug = coalesce(${l.slug ?? null}, slug),
      description = coalesce(${l.description === undefined ? null : sql.json(l.description as never)}::jsonb, description),
      contract_summary = coalesce(${l.contractSummary === undefined ? null : sql.json(l.contractSummary as never)}::jsonb, contract_summary),
      is_indexable = coalesce(${l.isIndexable ?? null}::boolean, is_indexable),
      show_places_count = coalesce(${l.showPlacesCount ?? null}::boolean, show_places_count),
      lock_version = lock_version + 1
     where engagement_id = ${engagementId} and status <> 'archived' and (${lockVersion}::int is null or lock_version = ${lockVersion}::int)
    returning id`;
  return rows.length === 1;
}

export async function setListingStatus(tx: DbTransaction, engagementId: string, expected: readonly string[], to: string): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.engagement_listings set status = ${to},
      published_at = case when ${to} = 'live' then coalesce(published_at, now()) else published_at end,
      closed_at = case when ${to} = 'closed' then now() else closed_at end,
      archived_at = case when ${to} = 'archived' then now() else archived_at end,
      lock_version = lock_version + 1
     where engagement_id = ${engagementId} and status = any(${expected as string[]}::text[]) returning id`;
  return rows.length === 1;
}

export async function setPlacesAndClosing(tx: DbTransaction, engagementId: string, placesCount: number | null | undefined, closesOn: string | null | undefined): Promise<void> {
  if (placesCount === undefined && closesOn === undefined) return;
  await sqlOf(tx)`update labs.engagements set
      places_count = case when ${placesCount === undefined} then places_count else ${placesCount ?? null}::int end,
      closes_on = case when ${closesOn === undefined} then closes_on else ${closesOn ?? null}::date end,
      lock_version = lock_version + 1
    where id = ${engagementId}`;
}

export async function slugInUse(tx: DbTransaction, slug: string, exceptEngagementId: string | null): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from labs.engagement_listings where slug = ${slug} and engagement_id is distinct from ${exceptEngagementId}::uuid`;
  return rows.length > 0;
}

export async function listingsToArchive(tx: DbTransaction, days: number, limit: number): Promise<{ engagementId: string; listingId: string }[]> {
  return sqlOf(tx)<{ engagementId: string; listingId: string }[]>`
    select engagement_id as "engagementId", id as "listingId" from labs.engagement_listings
     where status = 'closed' and closed_at <= now() - make_interval(days => ${days}) order by closed_at limit ${limit}`;
}

export async function setListingRedirect(tx: DbTransaction, engagementId: string, path: string): Promise<void> {
  await sqlOf(tx)`update labs.engagement_listings set redirect_to_path = ${path} where engagement_id = ${engagementId}`;
}

// public listing read model ---------------------------------------------------------------------------------------------
export interface PublicListingRow {
  readonly engagementId: string;
  readonly listingId: string;
  readonly slug: string;
  readonly listingStatus: string;
  readonly title: string;
  readonly summary: string;
  readonly briefTypeCodes: string[];
  readonly rateMinor: bigint;
  readonly rateUnit: string;
  readonly currency: string;
  readonly hoursPerWeekMin: number;
  readonly hoursPerWeekMax: number;
  readonly expectedLengthDays: number;
  readonly expectedStartOn: string;
  readonly expectedEndOn: string;
  readonly timeZone: string;
  readonly noticeDays: number;
  readonly monitoringPolicy: string;
  readonly proctoringScope: string | null;
  readonly sectorLabel: string;
  readonly clientDisplayName: string | null;
  readonly eligibleCountryCodes: string[];
  readonly workAuthorisationRequired: boolean;
  readonly visaSponsorshipOffered: boolean;
  readonly placesCount: number | null;
  readonly closesOn: string | null;
  readonly isProtected: boolean;
  readonly protectedCategories: string[];
  readonly description: Record<string, string>;
  readonly contractSummary: unknown;
  readonly isIndexable: boolean;
  readonly publishedAt: Instant | null;
  readonly closedAt: Instant | null;
}

const PCOLS = `engagement_id, listing_id, slug, listing_status, title, summary, brief_type_codes, rate_minor, rate_unit, currency, hours_per_week_min, hours_per_week_max,
  expected_length_days, expected_start_on::text as expected_start_on, expected_end_on::text as expected_end_on, time_zone, notice_days, monitoring_policy, proctoring_scope,
  sector_label, client_display_name, eligible_country_codes::text[] as eligible_country_codes, work_authorisation_required, visa_sponsorship_offered, places_count,
  closes_on::text as closes_on, is_protected, protected_categories, description, contract_summary, is_indexable, published_at, closed_at`;

function toPublic(r: Record<string, unknown>): PublicListingRow {
  return {
    engagementId: r['engagement_id'] as string, listingId: r['listing_id'] as string, slug: r['slug'] as string, listingStatus: r['listing_status'] as string,
    title: r['title'] as string, summary: r['summary'] as string, briefTypeCodes: r['brief_type_codes'] as string[], rateMinor: r['rate_minor'] as bigint,
    rateUnit: r['rate_unit'] as string, currency: r['currency'] as string, hoursPerWeekMin: r['hours_per_week_min'] as number, hoursPerWeekMax: r['hours_per_week_max'] as number,
    expectedLengthDays: r['expected_length_days'] as number, expectedStartOn: r['expected_start_on'] as string, expectedEndOn: r['expected_end_on'] as string,
    timeZone: r['time_zone'] as string, noticeDays: r['notice_days'] as number, monitoringPolicy: r['monitoring_policy'] as string, proctoringScope: (r['proctoring_scope'] as string | null) ?? null,
    sectorLabel: r['sector_label'] as string, clientDisplayName: (r['client_display_name'] as string | null) ?? null, eligibleCountryCodes: r['eligible_country_codes'] as string[],
    workAuthorisationRequired: r['work_authorisation_required'] as boolean, visaSponsorshipOffered: r['visa_sponsorship_offered'] as boolean,
    placesCount: (r['places_count'] as number | null) ?? null, closesOn: (r['closes_on'] as string | null) ?? null, isProtected: r['is_protected'] as boolean,
    protectedCategories: r['protected_categories'] as string[], description: r['description'] as Record<string, string>, contractSummary: r['contract_summary'],
    isIndexable: r['is_indexable'] as boolean, publishedAt: iso(r['published_at'] as Date | null), closedAt: iso(r['closed_at'] as Date | null),
  };
}

export async function listPublicListings(tx: DbTransaction, includeClosed: boolean, limit: number): Promise<PublicListingRow[]> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(
    `select ${PCOLS} from labs.public_engagement_facts where listing_status = 'live' or ($1 and listing_status = 'closed') order by published_at desc nulls last limit $2`,
    [includeClosed, limit],
  );
  return rows.map(toPublic);
}

export async function getPublicListingBySlug(tx: DbTransaction, slug: string): Promise<PublicListingRow | null> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(`select ${PCOLS} from labs.public_engagement_facts where slug = $1`, [slug]);
  return rows[0] ? toPublic(rows[0]) : null;
}

export interface PublicApplyFactsRow {
  readonly engagementId: string;
  readonly listingStatus: string;
  readonly engagementStatus: string;
  readonly title: string;
  readonly closesOn: string | null;
  readonly closedAt: Instant | null;
  readonly workAuthorisationRequired: boolean;
}

/**
 * The apply gate of a public engagement, by engagement id (`GetPublicEngagementFacts`; E-01, M-05).
 *
 * Every column is one `labs.public_engagement_facts` publishes and the `anon` column grant admits — the view's own
 * `listing_status in ('live','closed')` is the barrier, so an unlisted engagement answers no row rather than a
 * refusal. `engagement_status` is read because 12 §5.1 gates on the engagement being open, not on the listing
 * merely existing; `PCOLS` above does not carry it, because a listing card does not print it.
 */
export async function getPublicApplyFacts(tx: DbTransaction, engagementId: string): Promise<PublicApplyFactsRow | null> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(
    `select engagement_id, listing_status, engagement_status, title, closes_on::text as closes_on, closed_at, work_authorisation_required
       from labs.public_engagement_facts where engagement_id = $1`,
    [engagementId],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    engagementId: r['engagement_id'] as string,
    listingStatus: r['listing_status'] as string,
    engagementStatus: r['engagement_status'] as string,
    title: r['title'] as string,
    closesOn: (r['closes_on'] as string | null) ?? null,
    closedAt: iso(r['closed_at'] as Date | null),
    workAuthorisationRequired: r['work_authorisation_required'] as boolean,
  };
}

// notices ----------------------------------------------------------------------------------------------------------------
export interface NoticeRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly engagementId: string;
  readonly noticeType: NoticeType;
  readonly title: string;
  readonly whatChanges: string;
  readonly why: string;
  readonly options: unknown;
  readonly effectiveAt: Instant;
  readonly noticeGivenDays: number;
  readonly requiresAcknowledgement: boolean;
  readonly standardReleaseId: string | null;
  readonly previousRateMinor: bigint | null;
  readonly newRateMinor: bigint | null;
  readonly previousEndOn: string | null;
  readonly newEndOn: string | null;
  readonly authorRoleLabel: string;
  readonly decisionRecordId: string | null;
  readonly recipientCount: number;
  readonly issuedAt: Instant;
  readonly status: 'issued' | 'withdrawn';
  readonly withdrawnAt: Instant | null;
  readonly withdrawalReason: string | null;
}

const NCOLS = `id, lab_org_id, engagement_id, notice_type, title, what_changes, why, options, effective_at, notice_given_days, requires_acknowledgement, standard_release_id,
  previous_rate_minor, new_rate_minor, previous_end_on::text as previous_end_on, new_end_on::text as new_end_on, author_role_label, decision_record_id, recipient_count,
  issued_at, status, withdrawn_at, withdrawal_reason`;

function toNotice(r: Record<string, unknown>): NoticeRow {
  return {
    id: r['id'] as string, labOrgId: r['lab_org_id'] as string, engagementId: r['engagement_id'] as string, noticeType: r['notice_type'] as NoticeType, title: r['title'] as string,
    whatChanges: r['what_changes'] as string, why: r['why'] as string, options: r['options'], effectiveAt: isoReq(r['effective_at'] as Date), noticeGivenDays: r['notice_given_days'] as number,
    requiresAcknowledgement: r['requires_acknowledgement'] as boolean, standardReleaseId: (r['standard_release_id'] as string | null) ?? null,
    previousRateMinor: (r['previous_rate_minor'] as bigint | null) ?? null, newRateMinor: (r['new_rate_minor'] as bigint | null) ?? null,
    previousEndOn: (r['previous_end_on'] as string | null) ?? null, newEndOn: (r['new_end_on'] as string | null) ?? null, authorRoleLabel: r['author_role_label'] as string,
    decisionRecordId: (r['decision_record_id'] as string | null) ?? null, recipientCount: r['recipient_count'] as number, issuedAt: isoReq(r['issued_at'] as Date),
    status: r['status'] as NoticeRow['status'], withdrawnAt: iso(r['withdrawn_at'] as Date | null), withdrawalReason: (r['withdrawal_reason'] as string | null) ?? null,
  };
}

export async function insertNotice(
  tx: DbTransaction,
  n: {
    labOrgId: string; engagementId: string; noticeType: NoticeType; title: string; whatChanges: string; why: string; options: unknown; effectiveAt: Instant;
    noticeGivenDays: number; requiresAcknowledgement: boolean; standardReleaseId: string | null; previousRateMinor: bigint | null; newRateMinor: bigint | null;
    previousEndOn: string | null; newEndOn: string | null; authorRoleLabel: string; decisionRecordId: string | null; recipientCount: number; issuedBy: string;
  },
): Promise<string> {
  const sql = sqlOf(tx);
  // issued_at defaults to now() (transaction time): the engagement terms lock matches a rate notice on it (13 §6.2).
  const rows = await sql<{ id: string }[]>`
    insert into labs.engagement_notices (lab_org_id, engagement_id, notice_type, title, what_changes, why, options, effective_at, notice_given_days,
      requires_acknowledgement, standard_release_id, previous_rate_minor, new_rate_minor, previous_end_on, new_end_on, author_role_label, decision_record_id,
      recipient_count, issued_by)
    values (${n.labOrgId}, ${n.engagementId}, ${n.noticeType}, ${n.title}, ${n.whatChanges}, ${n.why}, ${sql.json(n.options as never)}, ${n.effectiveAt},
      ${n.noticeGivenDays}, ${n.requiresAcknowledgement}, ${n.standardReleaseId}, ${b(n.previousRateMinor)}, ${b(n.newRateMinor)}, ${n.previousEndOn}::date,
      ${n.newEndOn}::date, ${n.authorRoleLabel}, ${n.decisionRecordId}, ${n.recipientCount}, ${n.issuedBy})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function getNotice(tx: DbTransaction, noticeId: string): Promise<NoticeRow | null> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(`select ${NCOLS} from labs.engagement_notices where id = $1`, [noticeId]);
  return rows[0] ? toNotice(rows[0]) : null;
}

export async function listNotices(tx: DbTransaction, engagementId: string): Promise<NoticeRow[]> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(`select ${NCOLS} from labs.engagement_notices where engagement_id = $1 order by issued_at desc, id`, [engagementId]);
  return rows.map(toNotice);
}

export async function noticesForRelease(tx: DbTransaction, releaseId: string): Promise<NoticeRow[]> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(`select ${NCOLS} from labs.engagement_notices where standard_release_id = $1`, [releaseId]);
  return rows.map(toNotice);
}

export async function withdrawNotice(tx: DbTransaction, noticeId: string, reason: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.engagement_notices set status = 'withdrawn', withdrawn_at = now(), withdrawal_reason = ${reason}
                                where id = ${noticeId} and status = 'issued' returning id`;
  return rows.length === 1;
}

/** Acknowledgement counts per notice (staff and system only; labs see suppressed counts through the query). */
export async function ackCounts(tx: DbTransaction, noticeIds: readonly string[]): Promise<Map<string, number>> {
  if (noticeIds.length === 0) return new Map();
  const rows = await sqlOf(tx)<{ id: string; n: number }[]>`
    select engagement_notice_id as id, count(*)::int as n from labs.engagement_notice_acknowledgements
     where engagement_notice_id = any(${noticeIds as string[]}::uuid[]) group by engagement_notice_id`;
  return new Map(rows.map((r) => [r.id, r.n]));
}

export async function ownAcknowledgements(tx: DbTransaction, noticeIds: readonly string[]): Promise<Map<string, Instant>> {
  if (noticeIds.length === 0) return new Map();
  const rows = await sqlOf(tx)<{ id: string; recorded_at: Date }[]>`
    select engagement_notice_id as id, recorded_at from labs.engagement_notice_acknowledgements
     where engagement_notice_id = any(${noticeIds as string[]}::uuid[]) and practitioner_id = (select app.practitioner_id())`;
  return new Map(rows.map((r) => [r.id, isoReq(r.recorded_at)]));
}

/** Self-service insert as the practitioner (policy `__insert__owner`); duplicates are a no-op. */
export async function insertAcknowledgement(tx: DbTransaction, labOrgId: string, noticeId: string, practitionerId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`
    insert into labs.engagement_notice_acknowledgements (lab_org_id, engagement_notice_id, practitioner_id)
    values (${labOrgId}, ${noticeId}, ${practitionerId})
    on conflict (engagement_notice_id, practitioner_id) do nothing returning id`;
  return rows.length === 1;
}

export async function acknowledgementsForPractitioner(tx: DbTransaction, practitionerId: string): Promise<{ noticeType: string; listingTitle: string; sectorLabel: string; effectiveAt: Instant; acknowledgedAt: Instant }[]> {
  const rows = await sqlOf(tx)<{ notice_type: string; title: string; sector_label: string; effective_at: Date; recorded_at: Date }[]>`
    select n.notice_type, e.title, e.sector_label, n.effective_at, a.recorded_at
      from labs.engagement_notice_acknowledgements a
      join labs.engagement_notices n on n.id = a.engagement_notice_id and n.lab_org_id = a.lab_org_id
      join labs.engagements e on e.id = n.engagement_id and e.lab_org_id = n.lab_org_id
     where a.practitioner_id = ${practitionerId} order by a.recorded_at`;
  return rows.map((r) => ({ noticeType: r.notice_type, listingTitle: r.title, sectorLabel: r.sector_label, effectiveAt: isoReq(r.effective_at), acknowledgedAt: isoReq(r.recorded_at) }));
}
