/**
 * SQL for identity verifications (results only, C15), work-authorisation versions and their companion texts (35
 * R-126), background checks (v1) and the pool projection (11 §2.2).
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { BgcStatus } from '../domain/background-check';
import type { DocumentType, IdvCheck, IdvFailureCode, IdvStatus, ManualReviewReason, RequestedCheckCode } from '../domain/identity';

export interface IdvRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly method: 'provider' | 'manual_review';
  readonly reviewsId: string | null;
  readonly attemptNo: number;
  readonly status: IdvStatus;
  readonly provider: string | null;
  readonly vendorSessionRef: string | null;
  readonly handoffState: string | null;
  readonly failureCode: IdvFailureCode | null;
  readonly documentCountry: string | null;
  readonly documentType: DocumentType | null;
  readonly nameMatch: string | null;
  readonly checksPassed: IdvCheck[] | null;
  readonly vendorDataDeleteOn: string | null;
  readonly vendorDataDeletedAt: Date | null;
  readonly manualReviewReason: ManualReviewReason | null;
  readonly requestedCheckCode: RequestedCheckCode | null;
  readonly slaDueAt: Date | null;
  readonly decidedBy: string | null;
  readonly decisionRecordId: string | null;
  readonly startedAt: Date | null;
  readonly completedAt: Date | null;
  readonly createdAt: Date;
}

const idvRow = (r: Record<string, unknown>): IdvRow => ({
  id: r['id'] as string,
  practitionerId: r['practitioner_id'] as string,
  method: r['method'] as 'provider' | 'manual_review',
  reviewsId: r['reviews_id'] as string | null,
  attemptNo: r['attempt_no'] as number,
  status: r['status'] as IdvStatus,
  provider: r['provider'] as string | null,
  vendorSessionRef: r['vendor_session_ref'] as string | null,
  handoffState: r['handoff_state'] as string | null,
  failureCode: r['failure_code'] as IdvFailureCode | null,
  documentCountry: r['document_country'] as string | null,
  documentType: r['document_type'] as DocumentType | null,
  nameMatch: r['name_match'] as string | null,
  checksPassed: r['checks_passed'] as IdvCheck[] | null,
  vendorDataDeleteOn: r['vendor_data_delete_on'] as string | null,
  vendorDataDeletedAt: r['vendor_data_deleted_at'] as Date | null,
  manualReviewReason: r['manual_review_reason'] as ManualReviewReason | null,
  requestedCheckCode: r['requested_check_code'] as RequestedCheckCode | null,
  slaDueAt: r['sla_due_at'] as Date | null,
  decidedBy: r['decided_by'] as string | null,
  decisionRecordId: r['decision_record_id'] as string | null,
  startedAt: r['started_at'] as Date | null,
  completedAt: r['completed_at'] as Date | null,
  createdAt: r['created_at'] as Date,
});

const IDV_COLS = `*, to_char(vendor_data_delete_on, 'YYYY-MM-DD') as vendor_data_delete_on`;

export async function listIdv(tx: DbTransaction, practitionerId: string): Promise<IdvRow[]> {
  return (await sqlOf(tx).unsafe(`select ${IDV_COLS} from profile.identity_verifications where practitioner_id = $1 order by created_at`, [practitionerId])).map(idvRow);
}

export async function findIdv(tx: DbTransaction, id: string): Promise<IdvRow | null> {
  const rows = await sqlOf(tx).unsafe(`select ${IDV_COLS} from profile.identity_verifications where id = $1`, [id]);
  return rows[0] ? idvRow(rows[0]) : null;
}

export async function findIdvBySession(tx: DbTransaction, provider: string, sessionRef: string): Promise<IdvRow | null> {
  const rows = await sqlOf(tx).unsafe(`select ${IDV_COLS} from profile.identity_verifications where provider = $1 and vendor_session_ref = $2`, [provider, sessionRef]);
  return rows[0] ? idvRow(rows[0]) : null;
}

export async function insertProviderSession(w: DbTransaction, s: { practitionerId: string; attemptNo: number; provider: string; sessionRef: string; handoff: string }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`insert into profile.identity_verifications (practitioner_id, method, attempt_no, status, provider, vendor_session_ref, handoff_state, started_at)
    values (${s.practitionerId}, 'provider', ${s.attemptNo}, 'started', ${s.provider}, ${s.sessionRef}, ${s.handoff}, now()) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function applyIdvResult(
  w: DbTransaction,
  id: string,
  r: { status: IdvStatus; failureCode: IdvFailureCode | null; documentCountry: string | null; documentType: DocumentType | null; nameMatch: string | null; checksPassed: readonly IdvCheck[]; vendorDataDeleteOn: string | null; decisionRecordId: string | null; handoffState: string | null; terminal: boolean },
): Promise<void> {
  await sqlOf(w)`update profile.identity_verifications set status = ${r.status}, failure_code = ${r.failureCode}, document_country = ${r.documentCountry},
      document_type = ${r.documentType}, name_match = ${r.nameMatch}, checks_passed = ${r.checksPassed as string[]},
      vendor_data_delete_on = coalesce(${r.vendorDataDeleteOn}::date, vendor_data_delete_on), decision_record_id = ${r.decisionRecordId},
      handoff_state = coalesce(${r.handoffState}, handoff_state), completed_at = case when ${r.terminal} then now() else completed_at end
    where id = ${id}`;
}

export async function setHandoff(w: DbTransaction, id: string, handoff: 'none' | 'qr_shown' | 'on_phone' | 'returned'): Promise<void> {
  await sqlOf(w)`update profile.identity_verifications set handoff_state = ${handoff} where id = ${id} and status in ('started','processing')`;
}

export async function insertManualReview(w: DbTransaction, m: { practitionerId: string; reviewsId: string | null; attemptNo: number; reason: ManualReviewReason; slaDueAt: Date }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`insert into profile.identity_verifications (practitioner_id, method, reviews_id, attempt_no, status, manual_review_reason, sla_due_at, started_at)
    values (${m.practitionerId}, 'manual_review', ${m.reviewsId}, ${m.attemptNo}, 'in_review', ${m.reason}, ${m.slaDueAt}, now()) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function decideManualReview(
  w: DbTransaction,
  id: string,
  d: { status: 'passed' | 'in_review' | 'referred'; decidedBy: string; decisionRecordId: string; requestedCheckCode: RequestedCheckCode | null; slaDueAt: Date | null; provider: string | null; vendorSessionRef: string | null; vendorDataDeleteOn: string | null },
): Promise<void> {
  await sqlOf(w)`update profile.identity_verifications set status = ${d.status}, decided_by = ${d.decidedBy}, decision_record_id = ${d.decisionRecordId},
      requested_check_code = coalesce(${d.requestedCheckCode}, requested_check_code), sla_due_at = coalesce(${d.slaDueAt}, sla_due_at),
      provider = coalesce(${d.provider}, provider), vendor_session_ref = coalesce(${d.vendorSessionRef}, vendor_session_ref),
      vendor_data_delete_on = coalesce(${d.vendorDataDeleteOn}::date, vendor_data_delete_on),
      completed_at = case when ${d.status} in ('passed','referred') then now() else completed_at end
    where id = ${id} and status = 'in_review'`;
}

export async function staleSessions(tx: DbTransaction, olderThanMinutes: number, limit: number): Promise<IdvRow[]> {
  return (
    await sqlOf(tx).unsafe(
      `select ${IDV_COLS} from profile.identity_verifications where method = 'provider' and status in ('started','processing')
        and started_at < now() - make_interval(mins => $1) order by started_at limit $2`,
      [olderThanMinutes, limit],
    )
  ).map(idvRow);
}

export async function vendorDeletionsDue(tx: DbTransaction, today: string, limit: number): Promise<IdvRow[]> {
  return (
    await sqlOf(tx).unsafe(
      `select ${IDV_COLS} from profile.identity_verifications where vendor_session_ref is not null and vendor_data_deleted_at is null
        and vendor_data_delete_on is not null and vendor_data_delete_on <= $1::date order by vendor_data_delete_on limit $2`,
      [today, limit],
    )
  ).map(idvRow);
}

export async function markVendorDeleted(w: DbTransaction, id: string): Promise<boolean> {
  const rows = await sqlOf(w)`update profile.identity_verifications set vendor_data_deleted_at = now() where id = ${id} and vendor_data_deleted_at is null returning id`;
  return rows.length > 0;
}

/** On erasure every vendor session is due at once (11 §4.8). */
export async function bringVendorDeletionForward(w: DbTransaction, practitionerId: string, today: string): Promise<void> {
  await sqlOf(w)`update profile.identity_verifications set vendor_data_delete_on = ${today}::date
    where practitioner_id = ${practitionerId} and vendor_session_ref is not null and vendor_data_deleted_at is null
      and status in ('passed','failed','abandoned','referred','in_review')`;
}

export async function identityReviewQueue(tx: DbTransaction, limit: number): Promise<IdvRow[]> {
  return (await sqlOf(tx).unsafe(`select ${IDV_COLS} from profile.identity_verifications where status = 'in_review' order by sla_due_at nulls last limit $1`, [limit])).map(idvRow);
}

// ---- Work authorisation ------------------------------------------------------------------------------------------

export interface WorkAuthRow {
  readonly id: string;
  readonly versionNo: number;
  readonly residenceCountry: string;
  readonly taxResidenceCountry: string;
  readonly eligibilityStatus: 'eligible' | 'not_yet' | 'not_possible';
  readonly eligibilityRuleVersion: number;
  readonly status: 'current' | 'superseded';
  readonly declaredAt: Date;
  readonly detailsSha256: string | null;
}

export async function listWorkAuths(tx: DbTransaction, practitionerId: string): Promise<WorkAuthRow[]> {
  const rows = await sqlOf(tx)`select id, version_no, residence_country, tax_residence_country, eligibility_status, eligibility_rule_version, status, declared_at, details_sha256
    from profile.work_authorisations where practitioner_id = ${practitionerId} order by version_no`;
  return rows.map((r) => ({
    id: r['id'] as string,
    versionNo: r['version_no'] as number,
    residenceCountry: r['residence_country'] as string,
    taxResidenceCountry: r['tax_residence_country'] as string,
    eligibilityStatus: r['eligibility_status'] as WorkAuthRow['eligibilityStatus'],
    eligibilityRuleVersion: r['eligibility_rule_version'] as number,
    status: r['status'] as 'current' | 'superseded',
    declaredAt: r['declared_at'] as Date,
    detailsSha256: r['details_sha256'] as string | null,
  }));
}

export async function supersedeCurrentWorkAuth(w: DbTransaction, practitionerId: string): Promise<void> {
  await sqlOf(w)`update profile.work_authorisations set status = 'superseded' where practitioner_id = ${practitionerId} and status = 'current'`;
}

export async function insertWorkAuthText(w: DbTransaction, t: { sha256: string; practitionerId: string; region: string | null; city: string | null; postal: string | null; answers: Record<string, unknown> | null }): Promise<void> {
  const sql = sqlOf(w);
  await sql`insert into profile.work_authorisation_texts (details_sha256, practitioner_id, residence_region, residence_city, postal_code, jurisdiction_answers)
    values (${t.sha256}, ${t.practitionerId}, ${t.region}, ${t.city}, ${t.postal}, ${t.answers === null ? null : sql.json(t.answers as never)})
    on conflict (details_sha256) do nothing`;
}

export async function insertWorkAuth(
  w: DbTransaction,
  a: { practitionerId: string; versionNo: number; residence: string; taxResidence: string; detailsSha256: string | null; declarations: unknown; eligibility: string; ruleVersion: number; recordedBy: string | null },
): Promise<string> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`insert into profile.work_authorisations (practitioner_id, version_no, residence_country, details_sha256, tax_residence_country,
      declarations, declarations_schema_version, eligibility_status, eligibility_rule_version, status, declared_at, recorded_by)
    values (${a.practitionerId}, ${a.versionNo}, ${a.residence}, ${a.detailsSha256}, ${a.taxResidence}, ${sql.json(a.declarations as never)}, 1,
      ${a.eligibility}, ${a.ruleVersion}, 'current', now(), ${a.recordedBy}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function workAuthText(tx: DbTransaction, sha: string): Promise<{ region: string | null; city: string | null; postal: string | null } | null> {
  const rows = await sqlOf(tx)`select residence_region, residence_city, postal_code from profile.work_authorisation_texts where details_sha256 = ${sha}`;
  const r = rows[0];
  return r ? { region: r['residence_region'] as string | null, city: r['residence_city'] as string | null, postal: r['postal_code'] as string | null } : null;
}

// ---- Background checks (v1) --------------------------------------------------------------------------------------

export interface BgcRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly engagementId: string;
  readonly status: BgcStatus;
  readonly provider: string | null;
  readonly providerRef: string | null;
  readonly consentedAt: Date | null;
  readonly validUntil: string | null;
  readonly reuseScope: 'engagement' | 'practitioner';
  readonly resultReceivedAt: Date | null;
  readonly createdAt: Date;
}

const bgcRow = (r: Record<string, unknown>): BgcRow => ({
  id: r['id'] as string,
  practitionerId: r['practitioner_id'] as string,
  engagementId: r['engagement_id'] as string,
  status: r['status'] as BgcStatus,
  provider: r['provider'] as string | null,
  providerRef: r['provider_ref'] as string | null,
  consentedAt: r['consented_at'] as Date | null,
  validUntil: r['valid_until'] as string | null,
  reuseScope: r['reuse_scope'] as 'engagement' | 'practitioner',
  resultReceivedAt: r['result_received_at'] as Date | null,
  createdAt: r['created_at'] as Date,
});

const BGC_COLS = `*, to_char(valid_until, 'YYYY-MM-DD') as valid_until`;

export async function listBgc(tx: DbTransaction, practitionerId: string): Promise<BgcRow[]> {
  return (await sqlOf(tx).unsafe(`select ${BGC_COLS} from profile.background_checks where practitioner_id = $1 order by created_at`, [practitionerId])).map(bgcRow);
}

export async function findBgc(tx: DbTransaction, id: string): Promise<BgcRow | null> {
  const rows = await sqlOf(tx).unsafe(`select ${BGC_COLS} from profile.background_checks where id = $1`, [id]);
  return rows[0] ? bgcRow(rows[0]) : null;
}

export async function findBgcByProviderRef(tx: DbTransaction, provider: string, ref: string): Promise<BgcRow | null> {
  const rows = await sqlOf(tx).unsafe(`select ${BGC_COLS} from profile.background_checks where provider = $1 and provider_ref = $2`, [provider, ref]);
  return rows[0] ? bgcRow(rows[0]) : null;
}

export async function insertBgc(w: DbTransaction, practitionerId: string, engagementId: string, offerId: string | null): Promise<string | null> {
  const rows = await sqlOf(w)<{ id: string }[]>`insert into profile.background_checks (practitioner_id, engagement_id, required_by_offer_id)
    values (${practitionerId}, ${engagementId}, ${offerId}) on conflict (practitioner_id, engagement_id) do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function setBgc(
  w: DbTransaction,
  id: string,
  s: { status: BgcStatus; consentSections?: readonly string[]; consentSha?: string; provider?: string | null; providerRef?: string | null; resultReceived?: boolean; validUntil?: string | null },
): Promise<void> {
  await sqlOf(w)`update profile.background_checks set status = ${s.status},
      consent_sections_opened = coalesce(${(s.consentSections as string[] | undefined) ?? null}::text[], consent_sections_opened),
      consent_copy_sha256 = coalesce(${s.consentSha ?? null}, consent_copy_sha256),
      consented_at = case when ${s.consentSha !== undefined} then now() else consented_at end,
      provider = coalesce(${s.provider ?? null}, provider), provider_ref = coalesce(${s.providerRef ?? null}, provider_ref),
      result_received_at = case when ${s.resultReceived ?? false} then now() else result_received_at end,
      valid_until = coalesce(${s.validUntil ?? null}::date, valid_until)
    where id = ${id}`;
}

export async function expiredClearChecks(tx: DbTransaction, today: string, limit: number): Promise<BgcRow[]> {
  return (await sqlOf(tx).unsafe(`select ${BGC_COLS} from profile.background_checks where status = 'clear' and valid_until < $1::date limit $2`, [today, limit])).map(bgcRow);
}

// ---- Pool projection (PRF-7, PRF-9) -------------------------------------------------------------------------------

export interface PoolRowInput {
  readonly practitionerId: string;
  readonly fieldIds: readonly string[];
  readonly verifiedCredentialTypeIds: readonly string[];
  readonly maxYearsInPractice: number | null;
  readonly languageCodes: readonly string[];
  readonly hoursBand: string | null;
  readonly isIdentityVerified: boolean;
  readonly isLooking: boolean;
}

export async function upsertPoolRow(w: DbTransaction, p: PoolRowInput): Promise<void> {
  await sqlOf(w)`insert into profile.pool_index (practitioner_id, field_ids, verified_credential_type_ids, max_years_in_practice, language_codes, hours_band,
      region_group, is_identity_verified, is_looking, refreshed_at)
    values (${p.practitionerId}, ${p.fieldIds as string[]}::uuid[], ${p.verifiedCredentialTypeIds as string[]}::uuid[], ${p.maxYearsInPractice},
      ${p.languageCodes as string[]}, ${p.hoursBand}, null, ${p.isIdentityVerified}, ${p.isLooking}, now())
    on conflict (practitioner_id) do update set field_ids = excluded.field_ids, verified_credential_type_ids = excluded.verified_credential_type_ids,
      max_years_in_practice = excluded.max_years_in_practice, language_codes = excluded.language_codes, hours_band = excluded.hours_band,
      is_identity_verified = excluded.is_identity_verified, is_looking = excluded.is_looking, refreshed_at = now()`;
}

export async function deletePoolRow(w: DbTransaction, practitionerId: string): Promise<void> {
  await sqlOf(w)`delete from profile.pool_index where practitioner_id = ${practitionerId}`;
}

export async function setPoolLastPaid(w: DbTransaction, practitionerId: string, at: string): Promise<void> {
  await sqlOf(w)`update profile.pool_index set last_paid_at = greatest(coalesce(last_paid_at, '-infinity'), ${at}::timestamptz) where practitioner_id = ${practitionerId}`;
}

export async function activePractitionerIds(tx: DbTransaction, afterId: string | null, limit: number): Promise<string[]> {
  const rows = await sqlOf(tx)<{ id: string }[]>`select id from profile.practitioners where status = 'active' and (${afterId}::uuid is null or id > ${afterId}::uuid) order by id limit ${limit}`;
  return rows.map((r) => r.id);
}

export async function countPool(tx: DbTransaction, criteria: Record<string, unknown>, labOrgId: string | null): Promise<{ matching: number | null; active30d: number | null; available: number | null; suppressed: boolean; k: number | null }> {
  const sql = sqlOf(tx);
  const rows = await sql<{ matching_count: number | null; active_30d_count: number | null; available_count: number | null; is_suppressed: boolean; k_threshold: number | null }[]>`
    select * from profile.count_verified_pool(${sql.json(criteria as never)}, ${labOrgId})`;
  const r = rows[0];
  return { matching: r?.matching_count ?? null, active30d: r?.active_30d_count ?? null, available: r?.available_count ?? null, suppressed: r?.is_suppressed ?? true, k: r?.k_threshold ?? null };
}

export async function poolRowsFor(tx: DbTransaction, practitionerIds: readonly string[]): Promise<{ practitionerId: string; fieldIds: string[]; regionGroup: string | null; maxYears: number | null; languageCodes: string[] }[]> {
  const rows = await sqlOf(tx)`select practitioner_id, field_ids, region_group, max_years_in_practice, language_codes from profile.pool_index where practitioner_id = any(${practitionerIds as string[]}::uuid[])`;
  return rows.map((r) => ({ practitionerId: r['practitioner_id'] as string, fieldIds: r['field_ids'] as string[], regionGroup: r['region_group'] as string | null, maxYears: r['max_years_in_practice'] as number | null, languageCodes: r['language_codes'] as string[] }));
}
