/** SQL for offers, terms revisions and signatures (14 §2.2; §3.9; C3, C19). */
import type { DbTransaction } from '@pantheons/kernel';
import type { OfferTerms } from '../domain/offers';
import { sql } from './db';

export interface OfferRow {
  id: string; ref: string; labOrgId: string; engagementId: string; projectId: string; practitionerId: string; matchCandidateId: string | null;
  manualReasonCode: string | null; status: 'draft' | 'sent' | 'accepted' | 'declined' | 'expired' | 'withdrawn'; currentRevisionNo: number;
  acceptedRevisionNo: number | null; expiresAt: string | null; sentAt: string | null; acceptedAt: string | null; declinedAt: string | null;
  withdrawnReasonCode: string | null; belowPrivateMinimum: boolean; placeReserved: boolean; monitoringPolicyAckVersionRef: string | null; createdAt: string;
}
type Raw = {
  id: string; ref: string; lab_org_id: string; engagement_id: string; project_id: string; practitioner_id: string; match_candidate_id: string | null; manual_reason_code: string | null;
  status: OfferRow['status']; current_revision_no: number; accepted_revision_no: number | null; expires_at: Date | null; sent_at: Date | null; accepted_at: Date | null;
  declined_at: Date | null; withdrawn_reason_code: string | null; below_private_minimum: boolean; place_reserved: boolean; monitoring_policy_ack_version_ref: string | null; created_at: Date;
};
const COLS = `id, ref, lab_org_id, engagement_id, project_id, practitioner_id, match_candidate_id, manual_reason_code, status, current_revision_no, accepted_revision_no,
  expires_at, sent_at, accepted_at, declined_at, withdrawn_reason_code, below_private_minimum, place_reserved, monitoring_policy_ack_version_ref, created_at`;
const iso = (d: Date | null) => d?.toISOString() ?? null;
const toRow = (r: Raw): OfferRow => ({
  id: r.id, ref: r.ref, labOrgId: r.lab_org_id, engagementId: r.engagement_id, projectId: r.project_id, practitionerId: r.practitioner_id, matchCandidateId: r.match_candidate_id,
  manualReasonCode: r.manual_reason_code, status: r.status, currentRevisionNo: r.current_revision_no, acceptedRevisionNo: r.accepted_revision_no, expiresAt: iso(r.expires_at),
  sentAt: iso(r.sent_at), acceptedAt: iso(r.accepted_at), declinedAt: iso(r.declined_at), withdrawnReasonCode: r.withdrawn_reason_code, belowPrivateMinimum: r.below_private_minimum,
  placeReserved: r.place_reserved, monitoringPolicyAckVersionRef: r.monitoring_policy_ack_version_ref, createdAt: r.created_at.toISOString(),
});

export async function findOffer(tx: DbTransaction, id: string, lock = false): Promise<OfferRow | null> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.offers where id = $1${lock ? ' for update' : ''}`, [id]);
  return rows[0] ? toRow(rows[0]) : null;
}
export async function offersOfPractitioner(tx: DbTransaction, practitionerId: string): Promise<OfferRow[]> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.offers where practitioner_id = $1 order by created_at desc`, [practitionerId]);
  return rows.map(toRow);
}
export async function offersOfEngagement(tx: DbTransaction, engagementId: string, lock = false): Promise<OfferRow[]> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.offers where engagement_id = $1 order by created_at${lock ? ' for update' : ''}`, [engagementId]);
  return rows.map(toRow);
}
export async function offersOfProject(tx: DbTransaction, projectId: string): Promise<OfferRow[]> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.offers where project_id = $1 order by created_at desc`, [projectId]);
  return rows.map(toRow);
}
export async function dueOffers(tx: DbTransaction, now: string, limit: number): Promise<OfferRow[]> {
  const rows = await sql(tx).unsafe<Raw[]>(`select ${COLS} from staffing.offers where status in ('sent','accepted') and expires_at < $1 order by expires_at limit $2`, [now, limit]);
  return rows.map(toRow);
}

export interface RevisionRow { id: string; offerId: string; revisionNo: number; terms: OfferTerms; termsSha256: string; changedFields: string[]; paysLess: boolean; paysLessComparedRateMinor: string | null; windDownExampleMinor: string; recordedAt: string }
type RawRev = { id: string; offer_id: string; revision_no: number; terms: OfferTerms; terms_sha256: string; changed_fields: string[]; pays_less: boolean; pays_less_compared_rate_minor: string | null; wind_down_example_minor: string; recorded_at: Date };
const toRev = (r: RawRev): RevisionRow => ({ id: r.id, offerId: r.offer_id, revisionNo: r.revision_no, terms: r.terms, termsSha256: r.terms_sha256, changedFields: r.changed_fields, paysLess: r.pays_less, paysLessComparedRateMinor: r.pays_less_compared_rate_minor, windDownExampleMinor: r.wind_down_example_minor, recordedAt: r.recorded_at.toISOString() });
const REV_COLS = 'id, offer_id, revision_no, terms, terms_sha256, changed_fields, pays_less, pays_less_compared_rate_minor::text, wind_down_example_minor::text, recorded_at';

export async function revisionsOf(tx: DbTransaction, offerId: string): Promise<RevisionRow[]> {
  const rows = await sql(tx).unsafe<RawRev[]>(`select ${REV_COLS} from staffing.offer_revisions where offer_id = $1 order by revision_no`, [offerId]);
  return rows.map(toRev);
}
export async function currentRevision(tx: DbTransaction, offer: OfferRow): Promise<RevisionRow | null> {
  const rows = await sql(tx).unsafe<RawRev[]>(`select ${REV_COLS} from staffing.offer_revisions where offer_id = $1 and revision_no = $2`, [offer.id, offer.currentRevisionNo]);
  return rows[0] ? toRev(rows[0]) : null;
}

/** RFC 8785 hash of the terms, computed exactly as the revision trigger checks it (standing.jcs). */
export async function termsHash(tx: DbTransaction, terms: OfferTerms): Promise<string> {
  const s = sql(tx);
  const rows = await s<{ h: string }[]>`select standing.sha256_hex(standing.jcs(${s.json(terms as never)}::jsonb)) as h`;
  return (rows[0] as { h: string }).h;
}

export async function insertOffer(w: DbTransaction, o: { ref: string; labOrgId: string; engagementId: string; projectId: string; practitionerId: string; matchCandidateId: string | null; manualReasonCode: string | null; belowPrivateMinimum: boolean; belowMinimumReasonSha256: string | null }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.offers (ref, lab_org_id, engagement_id, project_id, practitioner_id, match_candidate_id, manual_reason_code, below_private_minimum, below_minimum_override_reason_sha256)
    values (${o.ref}, ${o.labOrgId}, ${o.engagementId}, ${o.projectId}, ${o.practitionerId}, ${o.matchCandidateId}, ${o.manualReasonCode}, ${o.belowPrivateMinimum}, ${o.belowMinimumReasonSha256}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function insertRevision(w: DbTransaction, r: { labOrgId: string; offerId: string; revisionNo: number; terms: OfferTerms; termsSha256: string; changedFields: string[]; changeReasonSha256: string | null; paysLess: boolean; comparedPlacementId: string | null; comparedRateMinor: string | null; windDownExampleMinor: string }): Promise<string> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`insert into staffing.offer_revisions (lab_org_id, offer_id, revision_no, terms, terms_sha256, changed_fields, change_reason_sha256, pays_less,
      pays_less_compared_placement_id, pays_less_compared_rate_minor, wind_down_example_minor)
    values (${r.labOrgId}, ${r.offerId}, ${r.revisionNo}, ${s.json(r.terms as never)}, ${r.termsSha256}, ${r.changedFields}, ${r.changeReasonSha256}, ${r.paysLess},
      ${r.comparedPlacementId}, ${r.comparedRateMinor}::bigint, ${r.windDownExampleMinor}::bigint) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function markSent(w: DbTransaction, id: string, by: string, at: string, expiresAt: string, belowMinimum: boolean, reasonSha: string | null): Promise<boolean> {
  const rows = await sql(w)`update staffing.offers set status = 'sent', sent_at = ${at}, sent_by = ${by}, expires_at = ${expiresAt}, place_reserved = true,
    below_private_minimum = ${belowMinimum}, below_minimum_override_reason_sha256 = coalesce(${reasonSha}, below_minimum_override_reason_sha256)
    where id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}
export async function markAccepted(w: DbTransaction, id: string, revisionNo: number, at: string, ackRef: string): Promise<boolean> {
  const rows = await sql(w)`update staffing.offers set status = 'accepted', accepted_at = ${at}, accepted_revision_no = ${revisionNo}, monitoring_policy_ack_version_ref = ${ackRef}
    where id = ${id} and status = 'sent' and current_revision_no = ${revisionNo} returning id`;
  return rows.length === 1;
}
export async function markDeclined(w: DbTransaction, id: string, at: string, reasons: string[]): Promise<boolean> {
  const rows = await sql(w)`update staffing.offers set status = 'declined', declined_at = ${at}, decline_reason_codes = ${reasons}, place_reserved = false where id = ${id} and status = 'sent' returning id`;
  return rows.length === 1;
}
export async function markClosed(w: DbTransaction, id: string, status: 'expired' | 'withdrawn', reason: string | null): Promise<boolean> {
  const rows = await sql(w)`update staffing.offers set status = ${status}, withdrawn_reason_code = ${reason}, place_reserved = false where id = ${id} and status in ('draft','sent','accepted') returning id`;
  return rows.length === 1;
}
export async function releasePlace(w: DbTransaction, id: string): Promise<void> {
  await sql(w)`update staffing.offers set place_reserved = false where id = ${id}`;
}
export async function extendExpiry(w: DbTransaction, id: string, expiresAt: string): Promise<void> {
  await sql(w)`update staffing.offers set expires_at = ${expiresAt} where id = ${id} and status in ('sent','accepted') and expires_at < ${expiresAt}`;
}

export interface SignatureRow { id: string; documentKind: string; documentSha256: string; documentVersionRef: string; signerKind: 'practitioner' | 'company'; signedAt: string; offerTermsSha256: string }
export async function signaturesOf(tx: DbTransaction, offerId: string): Promise<SignatureRow[]> {
  const rows = await sql(tx)<{ id: string; document_kind: string; document_sha256: string; document_version_ref: string; signer_kind: 'practitioner' | 'company'; signed_at: Date; offer_terms_sha256: string }[]>`
    select id, document_kind, document_sha256, document_version_ref, signer_kind, signed_at, offer_terms_sha256 from staffing.document_signatures where offer_id = ${offerId} order by signed_at`;
  return rows.map((r) => ({ id: r.id, documentKind: r.document_kind, documentSha256: r.document_sha256, documentVersionRef: r.document_version_ref, signerKind: r.signer_kind, signedAt: r.signed_at.toISOString(), offerTermsSha256: r.offer_terms_sha256 }));
}

/** Stores signer-entered text in the salted erasable companion and returns its hash (R-126). */
export async function putSignatureText(w: DbTransaction, labOrgId: string, kind: 'typed_name' | 'profile_confirmation', body: string): Promise<string> {
  const rows = await sql(w)<{ sha256: string }[]>`
    with salt as (select extensions.gen_random_bytes(16) as s)
    insert into staffing.document_signature_texts (sha256, salt, lab_org_id, kind, body)
    select encode(sha256(salt.s || convert_to(${body}, 'UTF8')), 'hex'), salt.s, ${labOrgId}, ${kind}, ${body} from salt returning sha256`;
  return (rows[0] as { sha256: string }).sha256;
}

export async function insertSignature(w: DbTransaction, s: { labOrgId: string; offerId: string; placementId: string | null; documentKind: string; documentVersionRef: string; documentSha256: string; summaryVersionRef: string | null; offerTermsSha256: string; signerKind: 'practitioner' | 'company'; signerUserId: string; typedNameSha256: string; profileConfirmationSha256: string | null; signedAt: string; ipRegion: string | null; decisionRecordId: string }): Promise<string | null> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.document_signatures (lab_org_id, offer_id, placement_id, document_kind, document_version_ref, document_sha256, summary_version_ref,
      offer_terms_sha256, signer_kind, signer_user_id, typed_name_sha256, profile_confirmation_sha256, signed_at, ip_region, decision_record_id)
    values (${s.labOrgId}, ${s.offerId}, ${s.placementId}, ${s.documentKind}, ${s.documentVersionRef}, ${s.documentSha256}, ${s.summaryVersionRef}, ${s.offerTermsSha256},
      ${s.signerKind}, ${s.signerUserId}, ${s.typedNameSha256}, ${s.profileConfirmationSha256}, ${s.signedAt}, ${s.ipRegion}, ${s.decisionRecordId})
    on conflict (offer_id, document_kind, signer_kind, document_sha256) do nothing returning id`;
  return rows[0]?.id ?? null;
}

/** Placements of a practitioner for the "pays less" comparison (C3). */
export async function placementHistory(tx: DbTransaction, practitionerId: string): Promise<{ placementId: string; fieldId: string; rateUnit: OfferTerms['rate']['unit']; currency: string; lockedRateMinor: string; endedOn: string | null; lockedAt: string }[]> {
  const rows = await sql(tx)<{ id: string; field_id: string; rate_unit: OfferTerms['rate']['unit']; currency: string; locked_rate_minor: string; ended_on: string | null; locked_at: Date }[]>`
    select id, field_id, rate_unit, currency, locked_rate_minor::text, ended_on::text, locked_at from staffing.placements where practitioner_id = ${practitionerId}`;
  return rows.map((r) => ({ placementId: r.id, fieldId: r.field_id, rateUnit: r.rate_unit, currency: r.currency, lockedRateMinor: r.locked_rate_minor, endedOn: r.ended_on, lockedAt: r.locked_at.toISOString() }));
}

export async function touchFeaturesOffered(w: DbTransaction, practitionerId: string, at: string, addedSeconds: number): Promise<void> {
  await sql(w)`update staffing.candidate_features set last_offered_at = ${at}, offers_last_30d = offers_last_30d + 1, idle_since = null,
    committed_weekly_seconds = committed_weekly_seconds + ${addedSeconds} where practitioner_id = ${practitionerId}`;
}
