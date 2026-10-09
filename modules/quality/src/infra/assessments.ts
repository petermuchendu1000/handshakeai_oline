/**
 * Review policies, submission assessments and rating observations (16 §2.2, §3.1, §3.14, §4.1).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, q, type Sql } from './sql';

export interface PolicyRow {
  id: string;
  labOrgId: string;
  projectId: string;
  engagementId: string;
  versionNo: number;
  status: string;
  sampleRateBps: number;
  rampUpFullReviewCount: number;
  postReleaseFullReviewCount: number;
  dualAuthorRateBps: number;
  authorsPerOverlapItem: number;
  refereeDoubleReviewRateBps: number;
  goldInjectionRateBps: number;
  goldItemMaxExposures: number;
  blindFirst: boolean;
  reworkRoundCap: number;
  challengeWindowDays: number;
  issueCategories: { key: string; label: string; clause_family?: string }[];
  agreementTargetKind: 'absolute' | 'ceiling_fraction' | null;
  agreementTargetBps: number | null;
  goldAccuracyTargetBps: number | null;
  calibrationRoundSize: number;
  calibrationThresholdCount: number;
  reviewLoadCapPerDay: number | null;
  samplingKeyVersion: number;
  sourceWorkflowVersionId: string | null;
}

const POLICY_COLUMNS = `id, lab_org_id as "labOrgId", project_id as "projectId", engagement_id as "engagementId", version_no as "versionNo",
  status, sample_rate_bps as "sampleRateBps", ramp_up_full_review_count as "rampUpFullReviewCount",
  post_release_full_review_count as "postReleaseFullReviewCount", dual_author_rate_bps as "dualAuthorRateBps",
  authors_per_overlap_item as "authorsPerOverlapItem", referee_double_review_rate_bps as "refereeDoubleReviewRateBps",
  gold_injection_rate_bps as "goldInjectionRateBps", gold_item_max_exposures as "goldItemMaxExposures", blind_first as "blindFirst",
  rework_round_cap as "reworkRoundCap", challenge_window_days as "challengeWindowDays", issue_categories as "issueCategories",
  agreement_target_kind as "agreementTargetKind", agreement_target_bps as "agreementTargetBps", gold_accuracy_target_bps as "goldAccuracyTargetBps",
  calibration_round_size as "calibrationRoundSize", calibration_threshold_count as "calibrationThresholdCount",
  review_load_cap_per_day as "reviewLoadCapPerDay", sampling_key_version as "samplingKeyVersion",
  source_workflow_version_id as "sourceWorkflowVersionId"`;

export async function activePolicy(tx: DbTransaction, engagementId: string): Promise<PolicyRow | null> {
  const rows = await q(tx).unsafe<PolicyRow[]>(`select ${POLICY_COLUMNS} from quality.review_policies where engagement_id = $1 and status = 'active'`, [engagementId]);
  return rows[0] ?? null;
}

export async function policyById(tx: DbTransaction, id: string): Promise<PolicyRow | null> {
  const rows = await q(tx).unsafe<PolicyRow[]>(`select ${POLICY_COLUMNS} from quality.review_policies where id = $1`, [id]);
  return rows[0] ?? null;
}

export async function policyForWorkflowVersion(tx: DbTransaction, engagementId: string, workflowVersionId: string | null): Promise<PolicyRow | null> {
  const rows = await q(tx).unsafe<PolicyRow[]>(
    `select ${POLICY_COLUMNS} from quality.review_policies where engagement_id = $1 and source_workflow_version_id is not distinct from $2 and status = 'active'`,
    [engagementId, workflowVersionId],
  );
  return rows[0] ?? null;
}

export type NewPolicy = Omit<PolicyRow, 'id' | 'versionNo' | 'status'>;

export async function insertActivePolicy(sql: Sql, p: NewPolicy, effectiveFrom: string): Promise<{ id: string; versionNo: number; supersededId: string | null }> {
  const prev = await sql<{ id: string }[]>`
    update quality.review_policies set status = 'superseded' where engagement_id = ${p.engagementId} and status = 'active' returning id`;
  const rows = await sql<{ id: string; version_no: number }[]>`
    insert into quality.review_policies (lab_org_id, project_id, engagement_id, version_no, status, source_workflow_version_id,
      sample_rate_bps, ramp_up_full_review_count, post_release_full_review_count, dual_author_rate_bps, authors_per_overlap_item,
      referee_double_review_rate_bps, gold_injection_rate_bps, gold_item_max_exposures, blind_first, rework_round_cap,
      challenge_window_days, issue_categories, agreement_target_kind, agreement_target_bps, gold_accuracy_target_bps,
      calibration_round_size, calibration_threshold_count, review_load_cap_per_day, sampling_key_version, effective_from)
    values (${p.labOrgId}, ${p.projectId}, ${p.engagementId},
      coalesce((select max(version_no) from quality.review_policies where engagement_id = ${p.engagementId}), 0) + 1,
      'active', ${p.sourceWorkflowVersionId}, ${p.sampleRateBps}, ${p.rampUpFullReviewCount}, ${p.postReleaseFullReviewCount},
      ${p.dualAuthorRateBps}, ${p.authorsPerOverlapItem}, ${p.refereeDoubleReviewRateBps}, ${p.goldInjectionRateBps},
      ${p.goldItemMaxExposures}, ${p.blindFirst}, ${p.reworkRoundCap}, ${p.challengeWindowDays}, ${sql.json(p.issueCategories as never)},
      ${p.agreementTargetKind}, ${p.agreementTargetBps}, ${p.goldAccuracyTargetBps}, ${p.calibrationRoundSize},
      ${p.calibrationThresholdCount}, ${p.reviewLoadCapPerDay}, ${p.samplingKeyVersion}, ${effectiveFrom})
    returning id, version_no`;
  const row = rows[0] as { id: string; version_no: number };
  return { id: row.id, versionNo: row.version_no, supersededId: prev[0]?.id ?? null };
}

export interface AssessmentRow {
  id: string;
  labOrgId: string | null;
  submissionId: string;
  briefId: string;
  itemId: string;
  engagementId: string | null;
  authorPractitionerId: string;
  fieldId: string;
  briefType: string;
  purpose: string;
  standardVersionId: string;
  revisionNo: number;
  previousAssessmentId: string | null;
  reworkRound: number;
  reviewPolicyId: string | null;
  samplingReason: string;
  inclusionProbabilityBps: number;
  samplingDrawHex: string | null;
  isSampled: boolean;
  status: string;
  acceptedVia: string | null;
  decidedAt: string | null;
  challengeWindowClosesAt: string | null;
  createdAt: string;
}

const ASSESSMENT_COLUMNS = `id, lab_org_id as "labOrgId", submission_id as "submissionId", brief_id as "briefId", item_id as "itemId",
  engagement_id as "engagementId", author_practitioner_id as "authorPractitionerId", field_id as "fieldId", brief_type as "briefType",
  purpose, standard_version_id as "standardVersionId", revision_no as "revisionNo", previous_assessment_id as "previousAssessmentId",
  rework_round as "reworkRound", review_policy_id as "reviewPolicyId", sampling_reason as "samplingReason",
  inclusion_probability_bps as "inclusionProbabilityBps", sampling_draw_hex as "samplingDrawHex", is_sampled as "isSampled", status,
  accepted_via as "acceptedVia", decided_at as "decidedAt", challenge_window_closes_at as "challengeWindowClosesAt", created_at as "createdAt"`;

function mapAssessment(r: AssessmentRow): AssessmentRow {
  return { ...r, decidedAt: iso(r.decidedAt), challengeWindowClosesAt: iso(r.challengeWindowClosesAt), createdAt: iso(r.createdAt) as string };
}

export async function assessmentBySubmission(tx: DbTransaction, submissionId: string): Promise<AssessmentRow | null> {
  const rows = await q(tx).unsafe<AssessmentRow[]>(`select ${ASSESSMENT_COLUMNS} from quality.submission_assessments where submission_id = $1`, [submissionId]);
  return rows[0] ? mapAssessment(rows[0]) : null;
}

export async function assessmentById(tx: DbTransaction, id: string, forUpdate = false): Promise<AssessmentRow | null> {
  const rows = await q(tx).unsafe<AssessmentRow[]>(`select ${ASSESSMENT_COLUMNS} from quality.submission_assessments where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? mapAssessment(rows[0]) : null;
}

/** The latest assessment of a brief (rework chain head). */
export async function latestAssessmentForBrief(tx: DbTransaction, briefId: string): Promise<AssessmentRow | null> {
  const rows = await q(tx).unsafe<AssessmentRow[]>(`select ${ASSESSMENT_COLUMNS} from quality.submission_assessments where brief_id = $1 order by revision_no desc, created_at desc limit 1`, [briefId]);
  return rows[0] ? mapAssessment(rows[0]) : null;
}

export async function openAssessmentsForBrief(tx: DbTransaction, briefId: string): Promise<AssessmentRow[]> {
  const rows = await q(tx).unsafe<AssessmentRow[]>(
    `select ${ASSESSMENT_COLUMNS} from quality.submission_assessments where brief_id = $1 and status in ('awaiting_review','in_review','rework_requested') for update`,
    [briefId],
  );
  return rows.map(mapAssessment);
}

export interface NewAssessment {
  labOrgId: string | null;
  submissionId: string;
  briefId: string;
  itemId: string;
  engagementId: string | null;
  authorPractitionerId: string;
  fieldId: string;
  briefType: string;
  purpose: string;
  standardVersionId: string;
  revisionNo: number;
  previousAssessmentId: string | null;
  reworkRound: number;
  reviewPolicyId: string | null;
  samplingReason: string;
  inclusionProbabilityBps: number;
  samplingDrawHex: string | null;
  isSampled: boolean;
  status: string;
  acceptedVia: string | null;
  decidedAt: string | null;
}

export async function insertAssessment(sql: Sql, a: NewAssessment): Promise<string> {
  const rows = await sql<{ id: string }[]>`
    insert into quality.submission_assessments (lab_org_id, submission_id, brief_id, item_id, engagement_id, author_practitioner_id,
      field_id, brief_type, purpose, standard_version_id, revision_no, previous_assessment_id, rework_round, review_policy_id,
      sampling_reason, inclusion_probability_bps, sampling_draw_hex, is_sampled, status, accepted_via, decided_at)
    values (${a.labOrgId}, ${a.submissionId}, ${a.briefId}, ${a.itemId}, ${a.engagementId}, ${a.authorPractitionerId}, ${a.fieldId},
      ${a.briefType}, ${a.purpose}, ${a.standardVersionId}, ${a.revisionNo}, ${a.previousAssessmentId}, ${a.reworkRound},
      ${a.reviewPolicyId}, ${a.samplingReason}, ${a.inclusionProbabilityBps}, ${a.samplingDrawHex}, ${a.isSampled}, ${a.status},
      ${a.acceptedVia}, ${a.decidedAt})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function setAssessmentStatus(
  sql: Sql,
  id: string,
  from: readonly string[],
  to: string,
  extra: { acceptedVia?: string; excludedReason?: string; decidedAt?: string; challengeWindowClosesAt?: string | null } = {},
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update quality.submission_assessments
       set status = ${to},
           accepted_via = coalesce(${extra.acceptedVia ?? null}, accepted_via),
           excluded_reason = coalesce(${extra.excludedReason ?? null}, excluded_reason),
           decided_at = coalesce(${extra.decidedAt ?? null}::timestamptz, decided_at),
           challenge_window_closes_at = coalesce(${extra.challengeWindowClosesAt ?? null}::timestamptz, challenge_window_closes_at)
     where id = ${id} and status = any(${from as string[]})
     returning id`;
  return rows.length === 1;
}

export async function setChallengeWindow(sql: Sql, id: string, closesAt: string): Promise<void> {
  await sql`update quality.submission_assessments set challenge_window_closes_at = ${closesAt} where id = ${id}`;
}

export async function setLengthRate(sql: Sql, submissionId: string, value: number): Promise<string | null> {
  const rows = await sql<{ id: string }[]>`update quality.submission_assessments set length_rate_ln = ${value} where submission_id = ${submissionId} returning id`;
  return rows[0]?.id ?? null;
}

/** Facts for the strata (16 §4.1 step 4). */
export async function authorSubmissionCounts(tx: DbTransaction, authorId: string, engagementId: string | null, sinceIso: string | null): Promise<{ prior: number; sinceRelease: number }> {
  if (engagementId === null) return { prior: 0, sinceRelease: 0 };
  const rows = await q(tx)<{ prior: number; since: number }[]>`
    select count(*) filter (where revision_no = 1)::int as prior,
           count(*) filter (where revision_no = 1 and ${sinceIso}::timestamptz is not null and created_at >= ${sinceIso}::timestamptz)::int as since
      from quality.submission_assessments
     where author_practitioner_id = ${authorId} and engagement_id = ${engagementId}`;
  return { prior: rows[0]?.prior ?? 0, sinceRelease: rows[0]?.since ?? 0 };
}

export async function hasAuthenticityTrigger(tx: DbTransaction, authorId: string, briefId: string): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`
    select exists (select 1 from quality.authenticity_signals s where s.brief_id = ${briefId} and s.status in ('recorded','linked'))
        or exists (select 1 from quality.authenticity_investigations i where i.subject_practitioner_id = ${authorId} and i.status <> 'decided') as ok`;
  return rows[0]?.ok === true;
}

export interface NewObservation {
  labOrgId: string | null;
  projectId: string | null;
  engagementId: string | null;
  itemId: string;
  unitKey: string;
  scaleKind: string;
  scaleKey: string;
  valueNum: number | null;
  valueCat: string | null;
  raterPractitionerId: string | null;
  raterRole: string;
  sourceType: string;
  sourceId: string;
  submissionRevisionNo: number | null;
  isFirstRevision: boolean;
  isFinal: boolean;
  isIndependent: boolean;
  purpose: string;
  standardVersionId: string;
  fieldId: string;
  briefType: string;
  clauseId: string | null;
  observedAt: string;
}

/** Upsert (the projection is rebuildable; `uq_rating_observations__source`). */
export async function upsertObservations(sql: Sql, rows: readonly NewObservation[]): Promise<number> {
  let n = 0;
  for (const o of rows) {
    await sql`
      insert into quality.rating_observations (lab_org_id, project_id, engagement_id, item_id, unit_key, scale_kind, scale_key, value_num,
        value_cat, rater_practitioner_id, rater_role, source_type, source_id, submission_revision_no, is_first_revision, is_final,
        is_independent, purpose, standard_version_id, field_id, brief_type, clause_id, observed_at)
      values (${o.labOrgId}, ${o.projectId}, ${o.engagementId}, ${o.itemId}, ${o.unitKey}, ${o.scaleKind}, ${o.scaleKey}, ${o.valueNum},
        ${o.valueCat}, ${o.raterPractitionerId}, ${o.raterRole}, ${o.sourceType}, ${o.sourceId}, ${o.submissionRevisionNo},
        ${o.isFirstRevision}, ${o.isFinal}, ${o.isIndependent}, ${o.purpose}, ${o.standardVersionId}, ${o.fieldId}, ${o.briefType},
        ${o.clauseId}, ${o.observedAt})
      on conflict (source_type, source_id, unit_key) do update
        set value_num = excluded.value_num, value_cat = excluded.value_cat, is_final = excluded.is_final,
            is_independent = excluded.is_independent, clause_id = excluded.clause_id`;
    n += 1;
  }
  return n;
}

export async function excludeObservationsForBrief(sql: Sql, submissionIds: readonly string[]): Promise<void> {
  if (submissionIds.length === 0) return;
  await sql`update quality.rating_observations set excluded = true where source_type = 'submission' and source_id = any(${submissionIds as string[]})`;
}

export async function markFinalObservations(sql: Sql, submissionId: string): Promise<void> {
  await sql`update quality.rating_observations set is_final = true where source_type = 'submission' and source_id = ${submissionId}`;
}

export async function projectIdForEngagement(tx: DbTransaction, engagementId: string | null): Promise<string | null> {
  if (!engagementId) return null;
  const rows = await q(tx)<{ project_id: string }[]>`select project_id from quality.review_policies where engagement_id = ${engagementId} order by version_no desc limit 1`;
  return rows[0]?.project_id ?? null;
}
