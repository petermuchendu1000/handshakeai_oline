/**
 * SQL over Standing's case tables (18 §2.2: account reviews, reasons, restrictions, appeals and their children,
 * decisions, findings, remedies, Standing events and statuses, conflict exclusions). One function per statement; reads
 * run as the transaction's current role (RLS decides what the actor sees), writes inside `ctx.asWriter('standing')`.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

const ts = (col: string): string => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const q = (tx: DbTransaction) => sqlOf(tx);

// ---- Account reviews ----------------------------------------------------------------------------------------------

export interface AccountReviewRow {
  id: string; ref: string; practitioner_id: string; kind: 'review' | 'information_request'; category: string; origin_module: string;
  origin_ref_type: string; origin_ref_id: string; status: string; opened_dr_id: string; opened_at: string; opened_by_role: string;
  respond_by_at: string; decision_promised_on: string; linked_hold_ids: string[]; pauses_new_record_sharing: boolean;
  accepted_finding_at: string | null; deciding_appeal_id: string | null; outcome: string | null; outcome_dr_id: string | null;
  decided_at: string | null; lock_version: number;
}

const REVIEW_COLS = `id, ref, practitioner_id, kind, category, origin_module, origin_ref_type, origin_ref_id, status, opened_dr_id,
  ${ts('opened_at')} as opened_at, opened_by_role, ${ts('respond_by_at')} as respond_by_at, to_char(decision_promised_on, 'YYYY-MM-DD') as decision_promised_on,
  linked_hold_ids, pauses_new_record_sharing, ${ts('accepted_finding_at')} as accepted_finding_at, deciding_appeal_id, outcome, outcome_dr_id,
  ${ts('decided_at')} as decided_at, lock_version`;

export async function accountReview(tx: DbTransaction, id: string): Promise<AccountReviewRow | null> {
  const rows = await q(tx).unsafe<AccountReviewRow[]>(`select ${REVIEW_COLS} from standing.account_reviews where id = $1::uuid`, [id]);
  return rows[0] ?? null;
}

export async function accountReviewByRef(tx: DbTransaction, ref: string): Promise<AccountReviewRow | null> {
  const rows = await q(tx).unsafe<AccountReviewRow[]>(`select ${REVIEW_COLS} from standing.account_reviews where ref = $1`, [ref]);
  return rows[0] ?? null;
}

export async function accountReviewsOf(tx: DbTransaction, practitionerId: string): Promise<AccountReviewRow[]> {
  return q(tx).unsafe<AccountReviewRow[]>(`select ${REVIEW_COLS} from standing.account_reviews where practitioner_id = $1::uuid order by opened_at desc limit 100`, [practitionerId]);
}

export async function reviewsPastWindow(tx: DbTransaction, limit: number, at: string): Promise<AccountReviewRow[]> {
  return q(tx).unsafe<AccountReviewRow[]>(
    `select ${REVIEW_COLS} from standing.account_reviews r
      where r.status in ('open','in_review') and r.kind = 'review' and r.respond_by_at < $2::timestamptz
        and not exists (select 1 from standing.appeals a where a.account_review_id = r.id and a.review_level = 1 and a.status <> 'withdrawn')
      order by r.respond_by_at limit $1`, [limit, at]);
}

export async function reviewsDueSoon(tx: DbTransaction, withinDays: number, limit: number): Promise<AccountReviewRow[]> {
  return q(tx).unsafe<AccountReviewRow[]>(
    `select ${REVIEW_COLS} from standing.account_reviews r
      where r.status = 'open' and r.kind = 'review' and r.respond_by_at > now() and r.respond_by_at <= now() + make_interval(days => $1)
        and not exists (select 1 from standing.appeals a where a.account_review_id = r.id and a.status <> 'withdrawn')
      order by r.respond_by_at limit $2`, [withinDays, limit]);
}

export async function setReviewStatus(w: DbTransaction, id: string, from: readonly string[], to: string, extra: { outcome?: string; outcomeDrId?: string; decidingAppealId?: string; acceptedFinding?: boolean } = {}): Promise<boolean> {
  const rows = await q(w)`
    update standing.account_reviews set status = ${to},
           outcome = coalesce(${extra.outcome ?? null}, outcome),
           outcome_dr_id = coalesce(${extra.outcomeDrId ?? null}::uuid, outcome_dr_id),
           decided_at = case when ${to} in ('decided','withdrawn','closed') then now() else decided_at end,
           deciding_appeal_id = coalesce(${extra.decidingAppealId ?? null}::uuid, deciding_appeal_id),
           accepted_finding_at = case when ${extra.acceptedFinding ?? false} then now() else accepted_finding_at end
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

/** Level-2 revision keeps status `decided` and revises the outcome (18 §3.1 self-transition). */
export async function reviseReviewOutcome(w: DbTransaction, id: string, outcome: string, drId: string): Promise<void> {
  await q(w)`update standing.account_reviews set outcome = ${outcome}, outcome_dr_id = ${drId}, decided_at = now() where id = ${id} and status = 'decided'`;
}

export interface ReasonRow {
  id: string; position: number; reason_code_id: string; family: string; code: string; practitioner_label_key: string | null;
  sentence_sha256: string; clause_ref: string; policy_document_version_id: string | null; method_sha256: string | null;
  resolution_hint_sha256: string; affects_record: boolean;
}

export async function reviewReasons(tx: DbTransaction, reviewId: string): Promise<ReasonRow[]> {
  return q(tx)<ReasonRow[]>`
    select r.id, r.position, r.reason_code_id, c.family, c.code, c.practitioner_label_key, r.sentence_sha256::text as sentence_sha256, r.clause_ref,
           r.policy_document_version_id, r.method_sha256::text as method_sha256, r.resolution_hint_sha256::text as resolution_hint_sha256, r.affects_record
      from standing.account_review_reasons r left join standing.reason_codes c on c.id = r.reason_code_id
     where r.account_review_id = ${reviewId} order by r.position`;
}

// ---- Restrictions -------------------------------------------------------------------------------------------------

export interface RestrictionRow {
  id: string; practitioner_id: string; account_review_id: string; scope: string; engagement_id: string | null; field_id: string | null;
  kind: string; status: string; reason_code: string; in_flight_policy: string; effective_from: string; review_on: string;
  imposed_dr_id: string; supersedes_id: string | null; lifted_at: string | null;
}

const RESTRICTION_COLS = `x.id, x.practitioner_id, x.account_review_id, x.scope, x.engagement_id, x.field_id, x.kind, x.status,
  c.family || '/' || c.code as reason_code, x.in_flight_policy, ${ts('x.effective_from')} as effective_from, to_char(x.review_on, 'YYYY-MM-DD') as review_on,
  x.imposed_dr_id, x.supersedes_id, ${ts('x.lifted_at')} as lifted_at`;

export async function restrictionsOfReview(tx: DbTransaction, reviewId: string): Promise<RestrictionRow[]> {
  return q(tx).unsafe<RestrictionRow[]>(`select ${RESTRICTION_COLS} from standing.restrictions x left join standing.reason_codes c on c.id = x.reason_code_id where x.account_review_id = $1::uuid order by x.effective_from`, [reviewId]);
}

export async function restrictionsOf(tx: DbTransaction, practitionerId: string, activeOnly: boolean): Promise<RestrictionRow[]> {
  return q(tx).unsafe<RestrictionRow[]>(
    `select ${RESTRICTION_COLS} from standing.restrictions x left join standing.reason_codes c on c.id = x.reason_code_id
      where x.practitioner_id = $1::uuid and (not $2 or x.status = 'active') order by x.effective_from desc limit 100`, [practitionerId, activeOnly]);
}

export async function activeRestrictionsAll(tx: DbTransaction, limit: number): Promise<RestrictionRow[]> {
  return q(tx).unsafe<RestrictionRow[]>(`select ${RESTRICTION_COLS} from standing.restrictions x left join standing.reason_codes c on c.id = x.reason_code_id where x.status = 'active' order by x.review_on limit $1`, [limit]);
}

export async function restrictionsForEngagement(tx: DbTransaction, engagementId: string): Promise<RestrictionRow[]> {
  return q(tx).unsafe<RestrictionRow[]>(`select ${RESTRICTION_COLS} from standing.restrictions x left join standing.reason_codes c on c.id = x.reason_code_id where x.engagement_id = $1::uuid and x.status = 'active'`, [engagementId]);
}

export async function restrictionsReviewDue(tx: DbTransaction): Promise<RestrictionRow[]> {
  return q(tx).unsafe<RestrictionRow[]>(`select ${RESTRICTION_COLS} from standing.restrictions x left join standing.reason_codes c on c.id = x.reason_code_id where x.status = 'active' and x.review_on <= current_date order by x.review_on limit 500`);
}

/** `standing.get_active_restrictions` (35 R-096): the synchronous read for 14, 15, 16 and app_system. */
export async function activeRestrictionsFor(tx: DbTransaction, practitionerId: string): Promise<{ restriction_id: string; scope: string; engagement_id: string | null; field_id: string | null; kind: string; in_flight_policy: string; effective_from: string; review_on: string }[]> {
  return q(tx).unsafe(
    `select restriction_id, scope, engagement_id, field_id, kind, in_flight_policy, ${ts('effective_from')} as effective_from, to_char(review_on, 'YYYY-MM-DD') as review_on
       from standing.get_active_restrictions($1::uuid)`, [practitionerId]);
}

// ---- Appeals ------------------------------------------------------------------------------------------------------

export interface AppealRow {
  id: string; ref: string; practitioner_id: string; subject_type: string; subject_id: string; account_review_id: string | null;
  original_dr_id: string; review_level: number; parent_appeal_id: string | null; origin: 'practitioner_request' | 'default_review';
  status: string; statement_sha256: string | null; has_new_evidence: boolean; is_late: boolean; late_reason_sha256: string | null;
  wants_call: boolean; field_id: string | null; requires_field_qualification: boolean; held_amount_minor: string | null; held_currency: string | null;
  submitted_at: string; sla_clock_id: string; decision_due_at: string; assigned_reviewer_user_id: string | null; assigned_at: string | null;
  escalated_at: string | null; extended_until: string | null; withdrawn_at: string | null; withdrawn_by_kind: string | null; lock_version: number;
}

const APPEAL_COLS = `id, ref, practitioner_id, subject_type, subject_id, account_review_id, original_dr_id, review_level, parent_appeal_id, origin, status,
  statement_sha256::text as statement_sha256, has_new_evidence, is_late, late_reason_sha256::text as late_reason_sha256, wants_call, field_id,
  requires_field_qualification, held_amount_minor::text as held_amount_minor, held_currency::text as held_currency, ${ts('submitted_at')} as submitted_at,
  sla_clock_id, ${ts('decision_due_at')} as decision_due_at, assigned_reviewer_user_id, ${ts('assigned_at')} as assigned_at, ${ts('escalated_at')} as escalated_at,
  ${ts('extended_until')} as extended_until, ${ts('withdrawn_at')} as withdrawn_at, withdrawn_by_kind, lock_version`;

export async function appeal(tx: DbTransaction, id: string): Promise<AppealRow | null> {
  const rows = await q(tx).unsafe<AppealRow[]>(`select ${APPEAL_COLS} from standing.appeals where id = $1::uuid`, [id]);
  return rows[0] ?? null;
}

export async function appealByRef(tx: DbTransaction, ref: string): Promise<AppealRow | null> {
  const rows = await q(tx).unsafe<AppealRow[]>(`select ${APPEAL_COLS} from standing.appeals where ref = $1`, [ref]);
  return rows[0] ?? null;
}

export async function appealsOfSubject(tx: DbTransaction, subjectType: string, subjectId: string): Promise<AppealRow[]> {
  return q(tx).unsafe<AppealRow[]>(`select ${APPEAL_COLS} from standing.appeals where subject_type = $1 and subject_id = $2::uuid order by review_level, submitted_at`, [subjectType, subjectId]);
}

export async function appealsOf(tx: DbTransaction, practitionerId: string): Promise<AppealRow[]> {
  return q(tx).unsafe<AppealRow[]>(`select ${APPEAL_COLS} from standing.appeals where practitioner_id = $1::uuid order by submitted_at desc limit 100`, [practitionerId]);
}

export async function openAppeals(tx: DbTransaction, limit: number): Promise<AppealRow[]> {
  return q(tx).unsafe<AppealRow[]>(
    `select ${APPEAL_COLS} from standing.appeals where status in ('submitted','assigned','escalated')
      order by (held_amount_minor is null), decision_due_at limit $1`, [limit]);
}

export async function openAppealsAssignedTo(tx: DbTransaction, userId: string): Promise<AppealRow[]> {
  return q(tx).unsafe<AppealRow[]>(`select ${APPEAL_COLS} from standing.appeals where assigned_reviewer_user_id = $1::uuid and status = 'assigned'`, [userId]);
}

/** `<subject ref>-R<level>` (E-42 "Reference AR-…-R1"); a fresh `RV-…` ref when that one is taken (a withdrawn request). */
export async function newAppealRef(tx: DbTransaction, subjectRef: string | null, level: number): Promise<string> {
  if (subjectRef) {
    const taken = await q(tx)`select 1 from standing.appeals where ref = ${`${subjectRef}-R${level}`}`;
    if (taken.length === 0) return `${subjectRef}-R${level}`;
  }
  const rows = await q(tx)<{ r: string }[]>`select app.new_ref('RV') as r`;
  return `${(rows[0] as { r: string }).r}-R${level}`;
}

export async function insertAppeal(w: DbTransaction, a: {
  ref: string; practitionerId: string; subjectType: string; subjectId: string; accountReviewId: string | null; originalDrId: string; reviewLevel: number;
  parentAppealId: string | null; origin: string; statementSha256: string | null; hasNewEvidence: boolean; isLate: boolean; lateReasonSha256: string | null;
  wantsCall: boolean; fieldId: string | null; requiresFieldQualification: boolean; slaClockId: string; decisionDueAt: string; id: string;
}): Promise<string> {
  const rows = await q(w)<{ id: string }[]>`
    insert into standing.appeals (id, ref, practitioner_id, subject_type, subject_id, account_review_id, original_dr_id, review_level, parent_appeal_id, origin,
      status, statement_sha256, has_new_evidence, is_late, late_reason_sha256, wants_call, field_id, requires_field_qualification, submitted_at, sla_clock_id, decision_due_at)
    values (${a.id}, ${a.ref}, ${a.practitionerId}, ${a.subjectType}, ${a.subjectId}, ${a.accountReviewId}, ${a.originalDrId}, ${a.reviewLevel}, ${a.parentAppealId}, ${a.origin},
      'submitted', ${a.statementSha256}, ${a.hasNewEvidence}, ${a.isLate}, ${a.lateReasonSha256}, ${a.wantsCall}, ${a.fieldId}, ${a.requiresFieldQualification}, now(), ${a.slaClockId}, ${a.decisionDueAt})
    returning id`;
  return (rows[0] as { id: string }).id;
}

/** A late practitioner request merges into the default review already opened (18 §4.3 step 4). */
export async function mergeIntoAppeal(w: DbTransaction, id: string, m: { statementSha256: string | null; isLate: boolean; lateReasonSha256: string | null; wantsCall: boolean }): Promise<void> {
  await q(w)`update standing.appeals set statement_sha256 = coalesce(${m.statementSha256}, statement_sha256), is_late = is_late or ${m.isLate},
                late_reason_sha256 = coalesce(${m.lateReasonSha256}, late_reason_sha256), wants_call = wants_call or ${m.wantsCall} where id = ${id}`;
}

export async function setAppealStatus(w: DbTransaction, id: string, from: readonly string[], to: string, extra: { reviewerUserId?: string | null; withdrawnBy?: string; extendedUntil?: string; decisionDueAt?: string } = {}): Promise<boolean> {
  const rows = await q(w)`
    update standing.appeals set status = ${to},
      assigned_reviewer_user_id = case when ${to} = 'assigned' then ${extra.reviewerUserId ?? null}::uuid when ${to} in ('submitted','escalated') then null else assigned_reviewer_user_id end,
      assigned_at = case when ${to} = 'assigned' then now() when ${to} in ('submitted','escalated') then null else assigned_at end,
      escalated_at = case when ${to} = 'escalated' then now() else escalated_at end,
      withdrawn_at = case when ${to} = 'withdrawn' then now() else withdrawn_at end,
      withdrawn_by_kind = case when ${to} = 'withdrawn' then ${extra.withdrawnBy ?? null} else withdrawn_by_kind end
     where id = ${id} and status = any(${from as string[]}) returning id`;
  return rows.length === 1;
}

export async function extendAppeal(w: DbTransaction, id: string, newDueAt: string): Promise<void> {
  await q(w)`update standing.appeals set extended_until = ${newDueAt}::timestamptz, decision_due_at = ${newDueAt}::timestamptz where id = ${id}`;
}

export async function setAppealDueAt(w: DbTransaction, clockId: string, dueAt: string): Promise<void> {
  await q(w)`update standing.appeals set decision_due_at = ${dueAt}::timestamptz where sla_clock_id = ${clockId}`;
}

export async function setAppealHeld(w: DbTransaction, reviewId: string, amountMinor: string | null, currency: string | null): Promise<void> {
  await q(w)`update standing.appeals set held_amount_minor = ${amountMinor}::bigint, held_currency = ${currency} where account_review_id = ${reviewId} and status in ('submitted','assigned','escalated')`;
}

export async function insertReasonResponse(w: DbTransaction, r: { appealId: string; reasonId: string | null; position: number; stance: string; responseSha256: string | null }): Promise<void> {
  await q(w)`insert into standing.appeal_reason_responses (appeal_id, account_review_reason_id, position, stance, response_sha256)
             values (${r.appealId}, ${r.reasonId}, ${r.position}, ${r.stance}, ${r.responseSha256}) on conflict (appeal_id, position) do nothing`;
}

export async function reasonResponses(tx: DbTransaction, appealId: string): Promise<{ position: number; account_review_reason_id: string | null; stance: string; response_sha256: string | null }[]> {
  return q(tx)`select position, account_review_reason_id, stance, response_sha256::text as response_sha256 from standing.appeal_reason_responses where appeal_id = ${appealId} order by position` as never;
}

export async function insertAttachment(w: DbTransaction, a: { appealId: string; kind: 'file' | 'system_record'; evidenceItemId: string | null; recordType: string | null; recordId: string | null; captionSha256: string | null; capturedEvidenceItemId?: string | null }): Promise<string> {
  const rows = await q(w)<{ id: string }[]>`
    insert into standing.appeal_attachments (appeal_id, kind, evidence_item_id, record_type, record_id, caption_sha256, captured_evidence_item_id)
    values (${a.appealId}, ${a.kind}, ${a.evidenceItemId}, ${a.recordType}, ${a.recordId}, ${a.captionSha256}, ${a.capturedEvidenceItemId ?? null}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function attachmentsOf(tx: DbTransaction, appealId: string): Promise<{ id: string; kind: string; evidence_item_id: string | null; record_type: string | null; record_id: string | null; captured_evidence_item_id: string | null; caption_sha256: string | null; recorded_at: string }[]> {
  return q(tx).unsafe(`select id, kind, evidence_item_id, record_type, record_id, captured_evidence_item_id, caption_sha256::text as caption_sha256, ${ts('recorded_at')} as recorded_at
                         from standing.appeal_attachments where appeal_id = $1::uuid order by recorded_at`, [appealId]);
}

// ---- Messages -----------------------------------------------------------------------------------------------------

export interface MessageRow {
  id: string; thread_type: string; account_review_id: string | null; appeal_id: string | null; kind: string; author_kind: string;
  author_user_id: string | null; visibility: string; addressed_to: string | null; due_at: string | null; in_reply_to_id: string | null;
  body_sha256: string; extension_business_days: number | null; recorded_at: string;
}

export async function insertMessage(w: DbTransaction, m: { threadType: 'account_review' | 'appeal'; threadId: string; kind: string; authorKind: string; authorUserId: string | null; visibility: 'practitioner_visible' | 'internal'; addressedTo?: string | null; dueAt?: string | null; inReplyToId?: string | null; bodySha256: string; extensionBusinessDays?: number | null }): Promise<string> {
  const rows = await q(w)<{ id: string }[]>`
    insert into standing.appeal_messages (thread_type, account_review_id, appeal_id, kind, author_kind, author_user_id, visibility, addressed_to, due_at, in_reply_to_id, body_sha256, extension_business_days)
    values (${m.threadType}, ${m.threadType === 'account_review' ? m.threadId : null}, ${m.threadType === 'appeal' ? m.threadId : null}, ${m.kind}, ${m.authorKind}, ${m.authorUserId},
            ${m.visibility}, ${m.addressedTo ?? null}, ${m.dueAt ?? null}::timestamptz, ${m.inReplyToId ?? null}, ${m.bodySha256}, ${m.extensionBusinessDays ?? null})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function messagesOf(tx: DbTransaction, threads: { reviewId: string | null; appealIds: readonly string[] }): Promise<MessageRow[]> {
  return q(tx).unsafe<MessageRow[]>(
    `select id, thread_type, account_review_id, appeal_id, kind, author_kind, author_user_id, visibility, addressed_to, ${ts('due_at')} as due_at, in_reply_to_id,
            body_sha256::text as body_sha256, extension_business_days, ${ts('recorded_at')} as recorded_at
       from standing.appeal_messages where account_review_id = $1::uuid or appeal_id = any($2::uuid[]) order by recorded_at`,
    [threads.reviewId, threads.appealIds as string[]]);
}

export async function message(tx: DbTransaction, id: string): Promise<MessageRow | null> {
  const rows = await q(tx).unsafe<MessageRow[]>(
    `select id, thread_type, account_review_id, appeal_id, kind, author_kind, author_user_id, visibility, addressed_to, ${ts('due_at')} as due_at, in_reply_to_id,
            body_sha256::text as body_sha256, extension_business_days, ${ts('recorded_at')} as recorded_at from standing.appeal_messages where id = $1::uuid`, [id]);
  return rows[0] ?? null;
}

// ---- Drafts -------------------------------------------------------------------------------------------------------

export interface DraftRow { id: string; practitioner_id: string; subject_type: string; subject_id: string; review_level: number; current_step: number; content: Record<string, unknown>; revision: number; updated_at: string; expires_at: string }

export async function draft(tx: DbTransaction, practitionerId: string, subjectType: string, subjectId: string, level: number): Promise<DraftRow | null> {
  const rows = await q(tx).unsafe<DraftRow[]>(
    `select id, practitioner_id, subject_type, subject_id, review_level, current_step, content, revision, ${ts('updated_at')} as updated_at, ${ts('expires_at')} as expires_at
       from standing.appeal_drafts where practitioner_id = $1::uuid and subject_type = $2 and subject_id = $3::uuid and review_level = $4`,
    [practitionerId, subjectType, subjectId, level]);
  return rows[0] ?? null;
}

export async function upsertDraft(w: DbTransaction, d: { practitionerId: string; subjectType: string; subjectId: string; level: number; step: number; content: Record<string, unknown>; expectedRevision: number; retentionDays: number }): Promise<{ revision: number; updated_at: string } | null> {
  const sql = q(w);
  if (d.expectedRevision === 0) {
    const rows = await sql<{ revision: number; updated_at: string }[]>`
      insert into standing.appeal_drafts (practitioner_id, subject_type, subject_id, review_level, current_step, content, expires_at)
      values (${d.practitionerId}, ${d.subjectType}, ${d.subjectId}, ${d.level}, ${d.step}, ${sql.json(d.content as never)}, now() + make_interval(days => ${d.retentionDays}))
      on conflict (practitioner_id, subject_type, subject_id, review_level) do nothing
      returning revision, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as updated_at`;
    return rows[0] ?? null;
  }
  const rows = await sql<{ revision: number; updated_at: string }[]>`
    update standing.appeal_drafts set current_step = ${d.step}, content = ${sql.json(d.content as never)}, revision = revision + 1, updated_at = now(),
           expires_at = now() + make_interval(days => ${d.retentionDays})
     where practitioner_id = ${d.practitionerId} and subject_type = ${d.subjectType} and subject_id = ${d.subjectId} and review_level = ${d.level} and revision = ${d.expectedRevision}
     returning revision, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as updated_at`;
  return rows[0] ?? null;
}

export async function deleteDraft(w: DbTransaction, practitionerId: string, subjectType: string, subjectId: string, level: number): Promise<void> {
  await q(w)`delete from standing.appeal_drafts where practitioner_id = ${practitionerId} and subject_type = ${subjectType} and subject_id = ${subjectId} and review_level = ${level}`;
}

export async function deleteExpiredDrafts(r: DbTransaction): Promise<number> {
  const rows = await q(r)`delete from standing.appeal_drafts where expires_at < now() returning id`;
  return rows.length;
}

// ---- Decisions, findings, remedies, feedback ------------------------------------------------------------------------

export interface DecisionRow { id: string; appeal_id: string; status: string; outcome: string | null; grounds: string | null; reasoning_text: string | null; reasoning_sha256: string | null; next_steps_sha256: string | null; decided_by_user_id: string | null; published_at: string | null; dr_id: string | null; lock_version: number; updated_by: string | null }

export async function decisionOf(tx: DbTransaction, appealId: string): Promise<DecisionRow | null> {
  const rows = await q(tx).unsafe<DecisionRow[]>(
    `select id, appeal_id, status, outcome, grounds, reasoning_text, reasoning_sha256::text as reasoning_sha256, next_steps_sha256::text as next_steps_sha256, decided_by_user_id,
            ${ts('published_at')} as published_at, dr_id, lock_version, updated_by from standing.appeal_decisions where appeal_id = $1::uuid`, [appealId]);
  return rows[0] ?? null;
}

export async function upsertDecisionDraft(w: DbTransaction, d: { appealId: string; outcome: string | null; grounds: string | null; reasoningText: string | null; lockVersion: number | null }): Promise<{ id: string; lock_version: number } | null> {
  const sql = q(w);
  if (d.lockVersion === null) {
    const rows = await sql<{ id: string; lock_version: number }[]>`
      insert into standing.appeal_decisions (appeal_id, status, outcome, grounds, reasoning_text) values (${d.appealId}, 'draft', ${d.outcome}, ${d.grounds}, ${d.reasoningText})
      on conflict (appeal_id) do nothing returning id, lock_version`;
    return rows[0] ?? null;
  }
  const rows = await sql<{ id: string; lock_version: number }[]>`
    update standing.appeal_decisions set outcome = ${d.outcome}, grounds = ${d.grounds}, reasoning_text = ${d.reasoningText}
     where appeal_id = ${d.appealId} and status = 'draft' and lock_version = ${d.lockVersion} returning id, lock_version`;
  return rows[0] ?? null;
}

export interface FindingRow { id: string; account_review_reason_id: string | null; position: number; finding: string; reasoning_text: string | null; reasoning_sha256: string | null; redaction_justified: boolean | null }

export async function findingsOf(tx: DbTransaction, decisionId: string): Promise<FindingRow[]> {
  return q(tx)<FindingRow[]>`select id, account_review_reason_id, position, finding, reasoning_text, reasoning_sha256::text as reasoning_sha256, redaction_justified
                               from standing.appeal_decision_findings where appeal_decision_id = ${decisionId} order by position`;
}

export async function replaceFindings(w: DbTransaction, decisionId: string, findings: readonly { reasonId: string | null; position: number; finding: string; reasoningText: string | null; redactionJustified: boolean | null }[]): Promise<void> {
  const sql = q(w);
  await sql`delete from standing.appeal_decision_findings where appeal_decision_id = ${decisionId}`;
  for (const f of findings) {
    await sql`insert into standing.appeal_decision_findings (appeal_decision_id, account_review_reason_id, position, finding, reasoning_text, redaction_justified)
              values (${decisionId}, ${f.reasonId}, ${f.position}, ${f.finding}, ${f.reasoningText}, ${f.redactionJustified})`;
  }
}

export async function publishFinding(w: DbTransaction, findingId: string, reasoningSha256: string | null): Promise<void> {
  await q(w)`update standing.appeal_decision_findings set reasoning_sha256 = ${reasoningSha256}, reasoning_text = null where id = ${findingId}`;
}

export async function publishDecision(w: DbTransaction, d: { appealId: string; lockVersion: number; outcome: string; grounds: string; reasoningSha256: string; nextStepsSha256: string | null; decidedBy: string; drId: string }): Promise<string | null> {
  const rows = await q(w)<{ id: string }[]>`
    update standing.appeal_decisions set status = 'published', outcome = ${d.outcome}, grounds = ${d.grounds}, reasoning_text = null, reasoning_sha256 = ${d.reasoningSha256},
           next_steps_sha256 = ${d.nextStepsSha256}, decided_by_user_id = ${d.decidedBy}, published_at = now(), dr_id = ${d.drId}
     where appeal_id = ${d.appealId} and status = 'draft' and lock_version = ${d.lockVersion} returning id`;
  return rows[0]?.id ?? null;
}

export interface RemedyRow { id: string; appeal_decision_id: string; direction: string; effect_type: string; target_module: string; target_ref_type: string | null; target_ref_id: string | null; amount_minor: string | null; currency: string | null; params: Record<string, unknown>; due_on: string | null; status: string; fulfilled_at: string | null; lock_version: number }

export async function insertRemedy(w: DbTransaction, r: { decisionId: string; direction: string; effectType: string; targetModule: string; targetRefType: string | null; targetRefId: string | null; amountMinor: string | null; currency: string | null; params: Record<string, unknown>; dueOn: string | null; status?: string }): Promise<string> {
  const rows = await q(w)<{ id: string }[]>`
    insert into standing.remedies (appeal_decision_id, direction, effect_type, target_module, target_ref_type, target_ref_id, amount_minor, currency, params, due_on, status, fulfilled_at)
    values (${r.decisionId}, ${r.direction}, ${r.effectType}, ${r.targetModule}, ${r.targetRefType}, ${r.targetRefId}, ${r.amountMinor}::bigint, ${r.currency}, ${q(w).json(r.params as never)}, ${r.dueOn}::date,
            ${r.status ?? 'ordered'}, case when ${r.status ?? 'ordered'} = 'fulfilled' then now() end)
    returning id`;
  return (rows[0] as { id: string }).id;
}

const REMEDY_COLS = `id, appeal_decision_id, direction, effect_type, target_module, target_ref_type, target_ref_id, amount_minor::text as amount_minor, currency::text as currency, params,
  to_char(due_on, 'YYYY-MM-DD') as due_on, status, ${ts('fulfilled_at')} as fulfilled_at, lock_version`;

export async function remediesOf(tx: DbTransaction, decisionId: string): Promise<RemedyRow[]> {
  return q(tx).unsafe<RemedyRow[]>(`select ${REMEDY_COLS} from standing.remedies where appeal_decision_id = $1::uuid order by created_at`, [decisionId]);
}

export async function remedy(tx: DbTransaction, id: string): Promise<RemedyRow | null> {
  const rows = await q(tx).unsafe<RemedyRow[]>(`select ${REMEDY_COLS} from standing.remedies where id = $1::uuid`, [id]);
  return rows[0] ?? null;
}

export async function remediesByTarget(tx: DbTransaction, effectTypes: readonly string[], targetRefId: string): Promise<RemedyRow[]> {
  return q(tx).unsafe<RemedyRow[]>(`select ${REMEDY_COLS} from standing.remedies where effect_type = any($1::text[]) and target_ref_id = $2::uuid and status = 'ordered'`, [effectTypes as string[], targetRefId]);
}

export async function remediesOpen(tx: DbTransaction, limit: number): Promise<RemedyRow[]> {
  return q(tx).unsafe<RemedyRow[]>(`select ${REMEDY_COLS} from standing.remedies where status in ('ordered','failed') order by due_on nulls last limit $1`, [limit]);
}

export async function setRemedyStatus(w: DbTransaction, id: string, from: string, to: string, fulfilmentEventId: string | null = null, lockVersion: number | null = null): Promise<boolean> {
  const rows = await q(w)`
    update standing.remedies set status = ${to}, fulfilled_at = case when ${to} = 'fulfilled' then now() else null end,
           fulfilment_event_id = coalesce(${fulfilmentEventId}::uuid, fulfilment_event_id)
     where id = ${id} and status = ${from} and (${lockVersion}::int is null or lock_version = ${lockVersion}) returning id`;
  return rows.length === 1;
}

export async function insertFeedback(tx: DbTransaction, f: { decisionId: string; practitionerId: string; score: number; commentSha256: string | null }): Promise<boolean> {
  const rows = await q(tx)`insert into standing.outcome_feedback (appeal_decision_id, practitioner_id, clarity_score, comment_sha256)
                           values (${f.decisionId}, ${f.practitionerId}, ${f.score}, ${f.commentSha256}) on conflict (appeal_decision_id) do nothing returning id`;
  return rows.length === 1;
}

export async function feedbackOf(tx: DbTransaction, decisionId: string): Promise<{ clarity_score: number } | null> {
  const rows = await q(tx)<{ clarity_score: number }[]>`select clarity_score from standing.outcome_feedback where appeal_decision_id = ${decisionId}`;
  return rows[0] ?? null;
}

// ---- Standing events, statuses, exclusions, texts, clocks ------------------------------------------------------------

export interface StandingEventRow { id: string; event_type: string; occurred_at: string; subject_type: string; subject_id: string; dr_id: string | null; dr_ref: string | null; outcome_code: string | null; facts: Record<string, unknown>; link_route: string; engagement_id: string | null }

export async function standingEventsOf(tx: DbTransaction, practitionerId: string, limit: number): Promise<StandingEventRow[]> {
  return q(tx).unsafe<StandingEventRow[]>(
    `select e.id, e.event_type, ${ts('e.occurred_at')} as occurred_at, e.subject_type, e.subject_id, e.dr_id, d.ref as dr_ref, e.outcome_code, e.facts, e.link_route, e.engagement_id
       from standing.standing_events e left join standing.practitioner_decision_records() d on d.id = e.dr_id
      where e.practitioner_id = $1::uuid order by e.occurred_at desc limit $2`, [practitionerId, limit]);
}

export async function standingEventsOfSubject(tx: DbTransaction, subjectType: string, subjectIds: readonly string[]): Promise<StandingEventRow[]> {
  return q(tx).unsafe<StandingEventRow[]>(
    `select e.id, e.event_type, ${ts('e.occurred_at')} as occurred_at, e.subject_type, e.subject_id, e.dr_id, null::text as dr_ref, e.outcome_code, e.facts, e.link_route, e.engagement_id
       from standing.standing_events e where e.subject_type = $1 and e.subject_id = any($2::uuid[]) order by e.occurred_at`, [subjectType, subjectIds as string[]]);
}

export async function appendStandingEvent(w: DbTransaction, e: { practitionerId: string; eventType: string; subjectType: string; subjectId: string; drId: string | null; linkRoute: string; facts?: Record<string, unknown>; outcomeCode?: string | null; engagementId?: string | null; sourceEventId?: string | null }): Promise<string | null> {
  const sql = q(w);
  const rows = await sql<{ id: string | null }[]>`
    select standing.append_standing_event(${e.practitionerId}, ${e.eventType}, ${e.subjectType}, ${e.subjectId}, ${e.drId}, ${e.linkRoute},
      ${sql.json((e.facts ?? {}) as never)}, ${e.outcomeCode ?? null}, ${e.engagementId ?? null}, ${e.sourceEventId ?? null}) as id`;
  return rows[0]?.id ?? null;
}

export async function recomputeStatus(w: DbTransaction, practitionerId: string, sourceEventId: string | null = null): Promise<string> {
  const rows = await q(w)<{ s: string }[]>`select standing.recompute_standing_status(${practitionerId}, ${sourceEventId}) as s`;
  return (rows[0] as { s: string }).s;
}

export interface StatusRow { practitioner_id: string; status: string; access_mode: string; active_scopes: string[]; open_account_review_count: number; open_appeal_count: number; active_notice_count: number; next_notice_end_on: string | null; most_urgent_type: string | null; most_urgent_id: string | null; computed_at: string }

export async function statusOf(tx: DbTransaction, practitionerId: string): Promise<StatusRow | null> {
  const rows = await q(tx).unsafe<StatusRow[]>(
    `select practitioner_id, status, access_mode, active_scopes, open_account_review_count, open_appeal_count, active_notice_count,
            to_char(next_notice_end_on, 'YYYY-MM-DD') as next_notice_end_on, most_urgent_type, most_urgent_id, ${ts('computed_at')} as computed_at
       from standing.standing_statuses where practitioner_id = $1::uuid`, [practitionerId]);
  return rows[0] ?? null;
}

export async function statusCounts(tx: DbTransaction): Promise<{ status: string; n: number }[]> {
  return q(tx)<{ status: string; n: number }[]>`select status, count(*)::int as n from standing.standing_statuses group by status`;
}

export async function allStatusPractitioners(tx: DbTransaction, limit: number, after: string | null): Promise<string[]> {
  const rows = await q(tx)<{ p: string }[]>`select practitioner_id as p from standing.standing_statuses where (${after}::uuid is null or practitioner_id > ${after}::uuid) order by practitioner_id limit ${limit}`;
  return rows.map((r) => r.p);
}

/** Notice counters come from 14's events; the projection keeps them (18 §4.8 step 2). */
export async function adjustNotice(w: DbTransaction, practitionerId: string, delta: number, nextEndOn: string | null): Promise<void> {
  await q(w)`
    insert into standing.standing_statuses (practitioner_id, status, access_mode, active_notice_count, next_notice_end_on, computed_at)
    values (${practitionerId}, 'good_standing', 'full', greatest(${delta}, 0), ${nextEndOn}::date, now())
    on conflict (practitioner_id) do update set active_notice_count = greatest(standing.standing_statuses.active_notice_count + ${delta}, 0),
      next_notice_end_on = case when greatest(standing.standing_statuses.active_notice_count + ${delta}, 0) = 0 then null else coalesce(${nextEndOn}::date, standing.standing_statuses.next_notice_end_on) end`;
}

export async function exclusionsOf(tx: DbTransaction, caseType: string, caseId: string): Promise<{ excluded_user_id: string; rule: string; source_ref_type: string | null; source_ref_id: string | null }[]> {
  // Direct read: RLS lets staff with appeals:read, jobs and Standing's writer see exclusion rows (the definer function
  // standing.get_conflict_exclusions is for other modules' writers).
  return q(tx)`select excluded_user_id, rule, source_ref_type, source_ref_id from standing.conflict_exclusions where case_type = ${caseType} and case_id = ${caseId} order by recorded_at, rule` as never;
}

export async function myExclusions(tx: DbTransaction, userId: string): Promise<{ case_type: string; case_id: string; rule: string; source_ref_id: string | null }[]> {
  return q(tx)`select case_type, case_id, rule, source_ref_id from standing.conflict_exclusions where excluded_user_id = ${userId}` as never;
}

export async function computeExclusions(w: DbTransaction, caseType: string, caseId: string, facts: readonly { userId: string; rule: string; sourceRefType?: string; sourceRefId?: string }[], job: string): Promise<number> {
  const sql = q(w);
  const rows = await sql<{ n: number }[]>`select standing.compute_conflict_exclusions(${caseType}, ${caseId}, ${sql.json(facts as never)}, ${job}) as n`;
  return rows[0]?.n ?? 0;
}

export async function storeText(w: DbTransaction, kind: string, body: string, locale: string, practitionerId: string | null): Promise<string> {
  const rows = await q(w)<{ h: string }[]>`select standing.store_text(${kind}, ${body}, ${locale}, ${practitionerId})::text as h`;
  return (rows[0] as { h: string }).h;
}

export async function citeEvidence(w: DbTransaction, c: { citedByType: string; citedById: string; evidenceItemId: string; position: number; visible: boolean; redactionReasonCode?: string | null; redactionNote?: string | null; locale: string }): Promise<void> {
  await q(w)`select standing.cite_evidence(${c.citedByType}, ${c.citedById}, ${c.evidenceItemId}, ${c.position}, ${c.visible}, ${c.redactionReasonCode ?? null}, ${c.redactionNote ?? null}, ${c.locale})`;
}

/** Texts a practitioner may read about themselves (`standing.practitioner_texts`). */
export async function practitionerTexts(tx: DbTransaction, hashes: readonly (string | null)[]): Promise<Map<string, string>> {
  const list = hashes.filter((h): h is string => typeof h === 'string');
  if (list.length === 0) return new Map();
  const rows = await q(tx)<{ text_sha256: string; body: string }[]>`select text_sha256, body from standing.practitioner_texts(${list as string[]})`;
  return new Map(rows.map((r) => [r.text_sha256, r.body]));
}

/** Staff read texts through the `decision_record_texts__select__staff` policy (`decision_records:read`). */
export async function staffTexts(tx: DbTransaction, hashes: readonly (string | null)[]): Promise<Map<string, string>> {
  const list = hashes.filter((h): h is string => typeof h === 'string');
  if (list.length === 0) return new Map();
  const rows = await q(tx)<{ text_sha256: string; body: string }[]>`select text_sha256::text as text_sha256, body from standing.decision_record_texts where text_sha256 = any(${list as string[]})`;
  return new Map(rows.map((r) => [r.text_sha256, r.body]));
}

export interface ClockRow { id: string; status: string; due_at: string; is_at_risk: boolean; breached_at: string | null; outcome: string | null }

export async function clock(tx: DbTransaction, id: string): Promise<ClockRow | null> {
  const rows = await q(tx).unsafe<ClockRow[]>(`select id, status, ${ts('due_at')} as due_at, is_at_risk, ${ts('breached_at')} as breached_at, outcome from platform.sla_clocks where id = $1::uuid`, [id]);
  return rows[0] ?? null;
}

export async function startAppealClock(w: DbTransaction, c: { appealId: string; practitionerId: string; target: number; parameterRef: string; calendarId: string | null; actorKind: string; actorId: string | null; correlationId: string }): Promise<{ id: string; due_at: string }> {
  const sql = q(w);
  const rows = await sql<{ id: string }[]>`select platform.start_clock('SLA-APPEAL', 'appeal', ${c.appealId}, ${c.target}, ${c.parameterRef}, ${c.calendarId},
      null, ${c.practitionerId}, null, null, ${c.actorKind}, ${c.actorId}, ${c.correlationId}) as id`;
  const id = (rows[0] as { id: string }).id;
  // The writer cannot read platform.sla_clocks; PreviewDueAt is the same computation start_clock made at now() (35 R-137).
  const due = await sql<{ d: string }[]>`select to_char(platform.preview_due_at('SLA-APPEAL', now(), ${c.target}, ${c.calendarId}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as d`;
  return { id, due_at: (due[0] as { d: string }).d };
}

export async function stopClock(w: DbTransaction, clockId: string, reason: string, actorKind: string, actorId: string | null, correlationId: string): Promise<void> {
  await q(w)`select platform.stop_clock(${clockId}, ${reason}, ${actorKind}, ${actorId}, ${correlationId})`;
}

export async function extendClock(w: DbTransaction, clockId: string, newDueAt: string, drId: string, actorKind: string, actorId: string | null, correlationId: string): Promise<void> {
  await q(w)`select platform.extend_clock(${clockId}, ${newDueAt}::timestamptz, 'practitioner_agreed_extension', ${drId}, ${actorKind}, ${actorId}, ${correlationId})`;
}

export async function explainBreach(w: DbTransaction, clockId: string, note: string, actorId: string | null, correlationId: string): Promise<void> {
  await q(w)`select platform.explain_breach(${clockId}, 'appeal_decided_late', ${note}, 'staff', ${actorId}, ${correlationId})`;
}

export async function calendarId(tx: DbTransaction, code: string): Promise<string | null> {
  const rows = await q(tx)<{ id: string }[]>`select id from platform.business_calendars where code = ${code} and status = 'active'`;
  return rows[0]?.id ?? null;
}

export async function addBusinessDays(tx: DbTransaction, calendar: string, from: string, days: number): Promise<string> {
  const rows = await q(tx)<{ d: string }[]>`select to_char(platform.add_business_time(${calendar}, ${from}::timestamptz, ${days}, 'business_days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as d`;
  return (rows[0] as { d: string }).d;
}

export async function newUuid(tx: DbTransaction): Promise<string> {
  const rows = await q(tx)<{ id: string }[]>`select app.uuid_v7() as id`;
  return (rows[0] as { id: string }).id;
}
