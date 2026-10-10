/** SQL for SOW lineages, versions, signatures (with the erasable name companion) and clause comments (13 §2.2, §3.6, §3.7). */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { SowVersionStatus } from '../domain/enums';
import type { SowBody } from '../domain/sow';
import { b, iso, sqlOf } from './sql';

export interface SowRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly projectId: string;
  readonly kind: 'initial' | 'amendment';
  readonly amendsSowId: string | null;
  readonly title: string;
  readonly status: 'negotiating' | 'signed' | 'void';
  readonly signedVersionId: string | null;
  readonly signedAt: Instant | null;
}

interface SowDb { id: string; lab_org_id: string; project_id: string; kind: SowRow['kind']; amends_sow_id: string | null; title: string; status: SowRow['status']; signed_version_id: string | null; signed_at: Date | null }
const toSow = (r: SowDb): SowRow => ({ id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, kind: r.kind, amendsSowId: r.amends_sow_id, title: r.title, status: r.status, signedVersionId: r.signed_version_id, signedAt: iso(r.signed_at) });

export async function getSow(tx: DbTransaction, sowId: string): Promise<SowRow | null> {
  const rows = await sqlOf(tx)<SowDb[]>`select id, lab_org_id, project_id, kind, amends_sow_id, title, status, signed_version_id, signed_at from labs.sows where id = ${sowId}`;
  return rows[0] ? toSow(rows[0]) : null;
}

export async function listSowsForProject(tx: DbTransaction, projectId: string): Promise<SowRow[]> {
  const rows = await sqlOf(tx)<SowDb[]>`select id, lab_org_id, project_id, kind, amends_sow_id, title, status, signed_version_id, signed_at
                                         from labs.sows where project_id = ${projectId} order by created_at`;
  return rows.map(toSow);
}

export async function insertSow(tx: DbTransaction, s: { labOrgId: string; projectId: string; kind: 'initial' | 'amendment'; amendsSowId: string | null; title: string }): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`insert into labs.sows (lab_org_id, project_id, kind, amends_sow_id, title)
    values (${s.labOrgId}, ${s.projectId}, ${s.kind}, ${s.amendsSowId}, ${s.title}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function markSowSigned(tx: DbTransaction, sowId: string, versionId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.sows set status = 'signed', signed_version_id = ${versionId}, signed_at = now()
                                where id = ${sowId} and status = 'negotiating' returning id`;
  return rows.length === 1;
}

export async function voidSow(tx: DbTransaction, sowId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.sows set status = 'void' where id = ${sowId} and status = 'negotiating' returning id`;
  return rows.length === 1;
}

/** Every SOW version column 13 reads (term columns as in `domain/sow.ts` SOW_TERM_KEYS). */
export interface SowVersionRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly sowId: string;
  readonly versionNo: number;
  readonly status: SowVersionStatus;
  readonly basedOnVersionId: string | null;
  readonly body: SowBody;
  readonly contentSha256: string | null;
  readonly pdfFileId: string | null;
  readonly pdfSha256: string | null;
  readonly terms: SowTerms;
  readonly windDownEstimateAsOf: Instant | null;
  readonly sentAt: Instant | null;
  readonly signedAt: Instant | null;
  readonly withdrawnReason: string | null;
  readonly updatedAt: Instant;
}

export interface SowTerms {
  currency: string;
  price_model: string;
  unit_prices: Record<string, unknown>;
  price_total_minor: bigint | null;
  price_range_min_minor: bigint | null;
  price_range_max_minor: bigint | null;
  pilot_price_minor: bigint | null;
  minimum_commitment_minor: bigint | null;
  billing_cadence: string;
  payment_terms_days: number;
  planned_items_count: number | null;
  planned_start_on: string | null;
  planned_end_on: string | null;
  agreement_target_bps: number | null;
  review_depth_bps: number | null;
  acceptance_criteria: Record<string, unknown>;
  auto_accept_days: number | null;
  delivery_schedule: unknown;
  security_tier: string;
  content_retention_days: number;
  breach_notice_hours: number;
  practitioner_notice_days: number;
  monitoring_policy: string;
  has_protected_assignments: boolean;
  lab_ending_notice_days: number;
  wind_down_billing: 'absorbed' | 'billed_at_cost';
  wind_down_estimate_minor: bigint | null;
  pay_share_disclosure: string;
  pay_share_bps: number | null;
  pay_share_band_min_bps: number | null;
  pay_share_band_max_bps: number | null;
  rework_at_our_cost: boolean;
  required_lab_signatures: number;
}

const VERSION_COLUMNS = `id, lab_org_id, sow_id, version_no, status, based_on_version_id, body, content_sha256, pdf_file_id, pdf_sha256,
  currency, price_model, unit_prices, price_total_minor, price_range_min_minor, price_range_max_minor, pilot_price_minor, minimum_commitment_minor,
  billing_cadence, payment_terms_days, planned_items_count, planned_start_on::text as planned_start_on, planned_end_on::text as planned_end_on,
  agreement_target_bps, review_depth_bps, acceptance_criteria, auto_accept_days, delivery_schedule, security_tier, content_retention_days,
  breach_notice_hours, practitioner_notice_days, monitoring_policy, has_protected_assignments, lab_ending_notice_days, wind_down_billing,
  wind_down_estimate_minor, wind_down_estimate_as_of, pay_share_disclosure, pay_share_bps, pay_share_band_min_bps, pay_share_band_max_bps,
  rework_at_our_cost, required_lab_signatures, sent_at, signed_at, withdrawn_reason, updated_at`;

type VersionDb = SowTerms & {
  id: string; lab_org_id: string; sow_id: string; version_no: number; status: SowVersionStatus; based_on_version_id: string | null; body: SowBody;
  content_sha256: string | null; pdf_file_id: string | null; pdf_sha256: string | null; wind_down_estimate_as_of: Date | null; sent_at: Date | null;
  signed_at: Date | null; withdrawn_reason: string | null; updated_at: Date;
};

function toVersion(r: VersionDb): SowVersionRow {
  const terms: SowTerms = {
    currency: r.currency, price_model: r.price_model, unit_prices: r.unit_prices, price_total_minor: r.price_total_minor, price_range_min_minor: r.price_range_min_minor,
    price_range_max_minor: r.price_range_max_minor, pilot_price_minor: r.pilot_price_minor, minimum_commitment_minor: r.minimum_commitment_minor,
    billing_cadence: r.billing_cadence, payment_terms_days: r.payment_terms_days, planned_items_count: r.planned_items_count, planned_start_on: r.planned_start_on,
    planned_end_on: r.planned_end_on, agreement_target_bps: r.agreement_target_bps, review_depth_bps: r.review_depth_bps, acceptance_criteria: r.acceptance_criteria,
    auto_accept_days: r.auto_accept_days, delivery_schedule: r.delivery_schedule, security_tier: r.security_tier, content_retention_days: r.content_retention_days,
    breach_notice_hours: r.breach_notice_hours, practitioner_notice_days: r.practitioner_notice_days, monitoring_policy: r.monitoring_policy,
    has_protected_assignments: r.has_protected_assignments, lab_ending_notice_days: r.lab_ending_notice_days, wind_down_billing: r.wind_down_billing,
    wind_down_estimate_minor: r.wind_down_estimate_minor, pay_share_disclosure: r.pay_share_disclosure, pay_share_bps: r.pay_share_bps,
    pay_share_band_min_bps: r.pay_share_band_min_bps, pay_share_band_max_bps: r.pay_share_band_max_bps, rework_at_our_cost: r.rework_at_our_cost,
    required_lab_signatures: r.required_lab_signatures,
  };
  return {
    id: r.id, labOrgId: r.lab_org_id, sowId: r.sow_id, versionNo: r.version_no, status: r.status, basedOnVersionId: r.based_on_version_id, body: r.body,
    contentSha256: r.content_sha256, pdfFileId: r.pdf_file_id, pdfSha256: r.pdf_sha256, terms, windDownEstimateAsOf: iso(r.wind_down_estimate_as_of),
    sentAt: iso(r.sent_at), signedAt: iso(r.signed_at), withdrawnReason: r.withdrawn_reason, updatedAt: iso(r.updated_at) as Instant,
  };
}

export async function getSowVersion(tx: DbTransaction, versionId: string): Promise<SowVersionRow | null> {
  const rows = await sqlOf(tx).unsafe<VersionDb[]>(`select ${VERSION_COLUMNS} from labs.sow_versions where id = $1`, [versionId]);
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function listSowVersions(tx: DbTransaction, sowId: string): Promise<SowVersionRow[]> {
  const rows = await sqlOf(tx).unsafe<VersionDb[]>(`select ${VERSION_COLUMNS} from labs.sow_versions where sow_id = $1 order by version_no desc`, [sowId]);
  return rows.map(toVersion);
}

export async function lastVersionNo(tx: DbTransaction, sowId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number | null }[]>`select max(version_no) as n from labs.sow_versions where sow_id = ${sowId}`;
  return rows[0]?.n ?? 0;
}

export async function openVersion(tx: DbTransaction, sowId: string): Promise<SowVersionRow | null> {
  const rows = await sqlOf(tx).unsafe<VersionDb[]>(`select ${VERSION_COLUMNS} from labs.sow_versions where sow_id = $1 and status in ('draft','sent','changes_requested')`, [sowId]);
  return rows[0] ? toVersion(rows[0]) : null;
}

export async function insertSowVersion(tx: DbTransaction, v: { labOrgId: string; sowId: string; versionNo: number; basedOnVersionId: string | null; body: SowBody; terms: SowTerms; windDownEstimateAsOf: Instant | null }): Promise<string> {
  const sql = sqlOf(tx);
  const t = v.terms;
  const rows = await sql<{ id: string }[]>`
    insert into labs.sow_versions (lab_org_id, sow_id, version_no, based_on_version_id, body, currency, price_model, unit_prices, price_total_minor,
      price_range_min_minor, price_range_max_minor, pilot_price_minor, minimum_commitment_minor, billing_cadence, payment_terms_days, planned_items_count,
      planned_start_on, planned_end_on, agreement_target_bps, review_depth_bps, acceptance_criteria, auto_accept_days, delivery_schedule, security_tier,
      content_retention_days, breach_notice_hours, practitioner_notice_days, monitoring_policy, has_protected_assignments, lab_ending_notice_days,
      wind_down_billing, wind_down_estimate_minor, wind_down_estimate_as_of, pay_share_disclosure, pay_share_bps, pay_share_band_min_bps,
      pay_share_band_max_bps, rework_at_our_cost, required_lab_signatures)
    values (${v.labOrgId}, ${v.sowId}, ${v.versionNo}, ${v.basedOnVersionId}, ${sql.json(v.body as never)}, ${t.currency}, ${t.price_model},
      ${sql.json(t.unit_prices as never)}, ${b(t.price_total_minor)}, ${b(t.price_range_min_minor)}, ${b(t.price_range_max_minor)}, ${b(t.pilot_price_minor)},
      ${b(t.minimum_commitment_minor)}, ${t.billing_cadence}, ${t.payment_terms_days}, ${t.planned_items_count}, ${t.planned_start_on}::date,
      ${t.planned_end_on}::date, ${t.agreement_target_bps}, ${t.review_depth_bps}, ${sql.json(t.acceptance_criteria as never)}, ${t.auto_accept_days},
      ${sql.json(t.delivery_schedule as never)}, ${t.security_tier}, ${t.content_retention_days}, ${t.breach_notice_hours}, ${t.practitioner_notice_days},
      ${t.monitoring_policy}, ${t.has_protected_assignments}, ${t.lab_ending_notice_days}, ${t.wind_down_billing}, ${b(t.wind_down_estimate_minor)},
      ${v.windDownEstimateAsOf}, ${t.pay_share_disclosure}, ${t.pay_share_bps}, ${t.pay_share_band_min_bps}, ${t.pay_share_band_max_bps},
      ${t.rework_at_our_cost}, ${t.required_lab_signatures})
    returning id`;
  return (rows[0] as { id: string }).id;
}

/** EditSowDraft: replaces body and terms while `draft` (optimistic on `updated_at`). */
export async function updateSowDraft(tx: DbTransaction, versionId: string, expectedUpdatedAt: Instant | null, body: SowBody, t: SowTerms, windDownEstimateAsOf: Instant | null): Promise<boolean> {
  const sql = sqlOf(tx);
  const rows = await sql`
    update labs.sow_versions set body = ${sql.json(body as never)}, currency = ${t.currency}, price_model = ${t.price_model}, unit_prices = ${sql.json(t.unit_prices as never)},
      price_total_minor = ${b(t.price_total_minor)}, price_range_min_minor = ${b(t.price_range_min_minor)}, price_range_max_minor = ${b(t.price_range_max_minor)},
      pilot_price_minor = ${b(t.pilot_price_minor)}, minimum_commitment_minor = ${b(t.minimum_commitment_minor)}, billing_cadence = ${t.billing_cadence},
      payment_terms_days = ${t.payment_terms_days}, planned_items_count = ${t.planned_items_count}, planned_start_on = ${t.planned_start_on}::date,
      planned_end_on = ${t.planned_end_on}::date, agreement_target_bps = ${t.agreement_target_bps}, review_depth_bps = ${t.review_depth_bps},
      acceptance_criteria = ${sql.json(t.acceptance_criteria as never)}, auto_accept_days = ${t.auto_accept_days}, delivery_schedule = ${sql.json(t.delivery_schedule as never)},
      security_tier = ${t.security_tier}, content_retention_days = ${t.content_retention_days}, breach_notice_hours = ${t.breach_notice_hours},
      practitioner_notice_days = ${t.practitioner_notice_days}, monitoring_policy = ${t.monitoring_policy}, has_protected_assignments = ${t.has_protected_assignments},
      lab_ending_notice_days = ${t.lab_ending_notice_days}, wind_down_billing = ${t.wind_down_billing}, wind_down_estimate_minor = ${b(t.wind_down_estimate_minor)},
      wind_down_estimate_as_of = ${windDownEstimateAsOf}, pay_share_disclosure = ${t.pay_share_disclosure}, pay_share_bps = ${t.pay_share_bps},
      pay_share_band_min_bps = ${t.pay_share_band_min_bps}, pay_share_band_max_bps = ${t.pay_share_band_max_bps}, rework_at_our_cost = ${t.rework_at_our_cost},
      required_lab_signatures = ${t.required_lab_signatures}
     where id = ${versionId} and status = 'draft' and (${expectedUpdatedAt}::timestamptz is null or date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', ${expectedUpdatedAt}::timestamptz))
    returning id`;
  return rows.length === 1;
}

/** draft → sent with the hash; any earlier sent or changes-requested version of the lineage is superseded first. */
export async function sendVersion(tx: DbTransaction, sowId: string, versionId: string, contentSha256: string, sentBy: string | null): Promise<boolean> {
  const sql = sqlOf(tx);
  await sql`update labs.sow_versions set status = 'superseded' where sow_id = ${sowId} and id <> ${versionId} and status in ('sent','changes_requested')`;
  const rows = await sql`update labs.sow_versions set status = 'sent', content_sha256 = ${contentSha256}, sent_at = now(), sent_by = ${sentBy}
                          where id = ${versionId} and status = 'draft' returning id`;
  return rows.length === 1;
}

export async function moveVersion(tx: DbTransaction, versionId: string, expected: readonly SowVersionStatus[], to: SowVersionStatus, withdrawnReason: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.sow_versions set status = ${to},
           signed_at = case when ${to} = 'signed' then now() else signed_at end,
           withdrawn_reason = case when ${to} = 'withdrawn' then ${withdrawnReason} else withdrawn_reason end
     where id = ${versionId} and status = any(${expected as string[]}::text[]) returning id`;
  return rows.length === 1;
}

export async function setVersionPdf(tx: DbTransaction, versionId: string, fileId: string, sha256: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.sow_versions set pdf_file_id = ${fileId}, pdf_sha256 = ${sha256} where id = ${versionId} and pdf_file_id is null returning id`;
  return rows.length === 1;
}

/** Signatures with their companion names (the name is null after erasure). */
export async function listSignatures(tx: DbTransaction, versionId: string): Promise<{ id: string; party: 'lab' | 'pantheons'; signerRole: string; signerUserId: string | null; method: string; signedContentSha256: string; typedName: string | null; signerTitle: string | null; recordedAt: Instant; envelopeRef: string | null }[]> {
  const rows = await sqlOf(tx)<{ id: string; party: 'lab' | 'pantheons'; signer_role: string; signer_user_id: string | null; method: string; signed_content_sha256: string; typed_name: string | null; signer_title: string | null; recorded_at: Date; envelope_ref: string | null }[]>`
    select s.id, s.party, s.signer_role, s.signer_user_id, s.method, s.signed_content_sha256, t.typed_name, t.signer_title, s.recorded_at, s.envelope_ref
      from labs.sow_signatures s
      left join labs.sow_signature_texts t on t.lab_org_id = s.lab_org_id and t.typed_name_sha256 = s.typed_name_sha256
     where s.sow_version_id = ${versionId} order by s.recorded_at`;
  return rows.map((r) => ({ id: r.id, party: r.party, signerRole: r.signer_role, signerUserId: r.signer_user_id, method: r.method, signedContentSha256: r.signed_content_sha256, typedName: r.typed_name, signerTitle: r.signer_title, recordedAt: iso(r.recorded_at) as Instant, envelopeRef: r.envelope_ref }));
}

export async function insertSignatureText(tx: DbTransaction, labOrgId: string, typedNameSha256: string, typedName: string, signerTitle: string | null): Promise<void> {
  await sqlOf(tx)`insert into labs.sow_signature_texts (lab_org_id, typed_name_sha256, typed_name, signer_title)
                  values (${labOrgId}, ${typedNameSha256}, ${typedName}, ${signerTitle})
                  on conflict (lab_org_id, typed_name_sha256) do nothing`;
}

export async function insertSignature(
  tx: DbTransaction,
  s: {
    labOrgId: string; sowVersionId: string; party: 'lab' | 'pantheons'; signerUserId: string | null; signerRole: 'lab_signer' | 'lab_guest_signer' | 'company_signatory';
    typedNameSha256: string; method: 'typed_in_app' | 'documenso' | 'lab_esign_upload'; signedContentSha256: string; reauthAt: Instant | null; envelopeRef: string | null;
    certificateFileId: string | null; executedCopyFileId: string | null; verifiedByStaffUserId: string | null; ipRegion: string | null; recordedBy: string | null;
  },
): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.sow_signatures (lab_org_id, sow_version_id, party, signer_user_id, signer_role, typed_name_sha256, method, signed_content_sha256,
      reauth_at, envelope_ref, certificate_file_id, executed_copy_file_id, verified_by_staff_user_id, ip_region, recorded_by)
    values (${s.labOrgId}, ${s.sowVersionId}, ${s.party}, ${s.signerUserId}, ${s.signerRole}, ${s.typedNameSha256}, ${s.method}, ${s.signedContentSha256},
      ${s.reauthAt}, ${s.envelopeRef}, ${s.certificateFileId}, ${s.executedCopyFileId}, ${s.verifiedByStaffUserId}, ${s.ipRegion}, ${s.recordedBy})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function signerAlreadySigned(tx: DbTransaction, versionId: string, signerUserId: string | null, envelopeRef: string | null): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from labs.sow_signatures where sow_version_id = ${versionId}
     and ((${signerUserId}::uuid is not null and signer_user_id = ${signerUserId}::uuid) or (${envelopeRef}::text is not null and envelope_ref = ${envelopeRef}::text))`;
  return rows.length > 0;
}

export interface SowCommentRow {
  readonly id: string;
  readonly clauseKey: string;
  readonly parentCommentId: string | null;
  readonly authorActorKind: 'lab_member' | 'staff';
  readonly authorUserId: string;
  readonly body: string;
  readonly isChangeRequest: boolean;
  readonly resolvedAt: Instant | null;
  readonly createdAt: Instant;
  readonly versionNo: number;
}

/** Threads by clause key across the lineage (13 §4.3 item 3: threads follow the clause). */
export async function listSowComments(tx: DbTransaction, sowId: string): Promise<SowCommentRow[]> {
  const rows = await sqlOf(tx)<{ id: string; clause_key: string; parent_comment_id: string | null; author_actor_kind: 'lab_member' | 'staff'; author_user_id: string; body: string; is_change_request: boolean; resolved_at: Date | null; created_at: Date; version_no: number }[]>`
    select c.id, c.clause_key, c.parent_comment_id, c.author_actor_kind, c.author_user_id, c.body, c.is_change_request, c.resolved_at, c.created_at, v.version_no
      from labs.sow_comments c join labs.sow_versions v on v.id = c.sow_version_id and v.lab_org_id = c.lab_org_id
     where v.sow_id = ${sowId} order by c.created_at`;
  return rows.map((r) => ({ id: r.id, clauseKey: r.clause_key, parentCommentId: r.parent_comment_id, authorActorKind: r.author_actor_kind, authorUserId: r.author_user_id, body: r.body, isChangeRequest: r.is_change_request, resolvedAt: iso(r.resolved_at), createdAt: iso(r.created_at) as Instant, versionNo: r.version_no }));
}

export async function insertSowComment(tx: DbTransaction, c: { labOrgId: string; sowVersionId: string; clauseKey: string; parentCommentId: string | null; authorUserId: string; authorActorKind: 'lab_member' | 'staff'; body: string; isChangeRequest: boolean }): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.sow_comments (lab_org_id, sow_version_id, clause_key, parent_comment_id, author_user_id, author_actor_kind, body, is_change_request)
    values (${c.labOrgId}, ${c.sowVersionId}, ${c.clauseKey}, ${c.parentCommentId}, ${c.authorUserId}, ${c.authorActorKind}, ${c.body}, ${c.isChangeRequest})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function getSowComment(tx: DbTransaction, commentId: string): Promise<{ id: string; labOrgId: string; sowVersionId: string; authorUserId: string; resolvedAt: Instant | null } | null> {
  const rows = await sqlOf(tx)<{ id: string; lab_org_id: string; sow_version_id: string; author_user_id: string; resolved_at: Date | null }[]>`
    select id, lab_org_id, sow_version_id, author_user_id, resolved_at from labs.sow_comments where id = ${commentId}`;
  const r = rows[0];
  return r ? { id: r.id, labOrgId: r.lab_org_id, sowVersionId: r.sow_version_id, authorUserId: r.author_user_id, resolvedAt: iso(r.resolved_at) } : null;
}

export async function resolveSowComment(tx: DbTransaction, commentId: string, by: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.sow_comments set resolved_at = now(), resolved_by = ${by} where id = ${commentId} and resolved_at is null returning id`;
  return rows.length === 1;
}

export interface DemandSowRow {
  readonly projectId: string;
  readonly labOrgId: string;
  readonly sowStatus: string;
  readonly signed: boolean;
  readonly plannedStartOn: string | null;
  readonly plannedEndOn: string | null;
  readonly engagements: { fieldId: string; placesCount: number | null; hoursPerWeekMin: number; expectedStartOn: string; expectedEndOn: string }[];
}

/**
 * Demand sources for 14's capacity forecast (`ListDemandSchedule`; 13 §5.2): one row per project with a SOW still
 * in play — `signed` is S(w), `negotiating` is the pipeline — with the project's live engagements and the field each
 * one draws on.
 *
 * The field comes from the engagement's Standard (`labs.standards.field_id`), and the hours from the engagement's
 * own places and weekly commitment, so a demand figure is the terms the lab signed rather than a reading of the
 * SOW's free-form `delivery_schedule` jsonb, which carries planned batches of items and no hours at all. Void SOWs
 * and engagements that are over (`closed`, `ended`) place no demand and are left out. No practitioner data.
 */
export async function demandSources(tx: DbTransaction): Promise<DemandSowRow[]> {
  const rows = await sqlOf(tx)<{
    project_id: string; lab_org_id: string; sow_status: string; planned_start_on: string | null; planned_end_on: string | null;
    field_id: string | null; places_count: number | null; hours_per_week_min: number | null; expected_start_on: string | null; expected_end_on: string | null;
  }[]>`
    with sow_plan as (
      -- One row per project, not per SOW: an engagement belongs to its project, so a project holding a signed SOW
      -- and a negotiating amendment at the same time must not have its hours counted once as signed and again as
      -- pipeline. Signed wins, and its own version supplies the planned dates.
      select distinct on (s.project_id)
             s.project_id, s.lab_org_id, s.status as sow_status,
             coalesce(s.signed_version_id, (select v2.id from labs.sow_versions v2
                                             where v2.sow_id = s.id and v2.lab_org_id = s.lab_org_id
                                             order by v2.version_no desc limit 1)) as version_id
        from labs.sows s
       where s.status in ('signed', 'negotiating')
       order by s.project_id, (s.status = 'signed') desc, s.signed_at desc nulls last, s.id
    )
    select sp.project_id, sp.lab_org_id, sp.sow_status,
           v.planned_start_on::text as planned_start_on, v.planned_end_on::text as planned_end_on,
           st.field_id, e.places_count, e.hours_per_week_min,
           e.expected_start_on::text as expected_start_on, e.expected_end_on::text as expected_end_on
      from sow_plan sp
      left join labs.sow_versions v on v.id = sp.version_id and v.lab_org_id = sp.lab_org_id
      left join labs.engagements e on e.project_id = sp.project_id and e.lab_org_id = sp.lab_org_id and e.status in ('draft', 'open')
      left join labs.standards st on st.id = e.standard_id and st.lab_org_id = e.lab_org_id
     order by sp.project_id`;
  const byProject = new Map<string, DemandSowRow>();
  for (const r of rows) {
    const key = r.project_id;
    const row = byProject.get(key) ?? {
      projectId: r.project_id, labOrgId: r.lab_org_id, sowStatus: r.sow_status, signed: r.sow_status === 'signed',
      plannedStartOn: r.planned_start_on, plannedEndOn: r.planned_end_on, engagements: [],
    };
    if (r.field_id !== null && r.hours_per_week_min !== null && r.expected_start_on !== null && r.expected_end_on !== null) {
      row.engagements.push({ fieldId: r.field_id, placesCount: r.places_count, hoursPerWeekMin: r.hours_per_week_min, expectedStartOn: r.expected_start_on, expectedEndOn: r.expected_end_on });
    }
    byProject.set(key, row);
  }
  return [...byProject.values()];
}

/** The signed version of a project's current SOW (open guards, wind-down billing, invoice pricing). */
export async function signedVersionForProject(tx: DbTransaction, projectId: string): Promise<SowVersionRow | null> {
  const rows = await sqlOf(tx).unsafe<VersionDb[]>(
    `select ${VERSION_COLUMNS.split(',').map((c) => `v.${c.trim()}`).join(', ')}
       from labs.projects p join labs.sows s on s.id = p.current_sow_id and s.lab_org_id = p.lab_org_id and s.status = 'signed'
       join labs.sow_versions v on v.id = s.signed_version_id and v.lab_org_id = s.lab_org_id
      where p.id = $1`,
    [projectId],
  );
  return rows[0] ? toVersion(rows[0]) : null;
}
