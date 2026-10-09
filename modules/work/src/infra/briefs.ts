/**
 * SQL for briefs, items' authoring slots, drafts and draft answers (15 §2.2, §4.1, §4.2). Reads run in whatever role
 * the caller is in (the actor's, so RLS applies; or writer_work after authorisation); writes are called inside
 * `ctx.asWriter('work', …)`. Transition updates always name the expected status (`where status = any($from)`, 00 §8.5).
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { BriefStatus } from '../domain/machines';
import { at, atReq, BRIEF_COLUMNS, ITEM_COLUMNS, toBrief, toItem, type BriefRow, type ItemRow, type RawRow } from './rows';

export async function findBrief(tx: DbTransaction, briefId: string, lock = false): Promise<BriefRow | null> {
  const sql = sqlOf(tx);
  const rows = lock
    ? await sql<RawRow[]>`select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b where b.id = ${briefId} for update`
    : await sql<RawRow[]>`select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b where b.id = ${briefId}`;
  return rows[0] ? toBrief(rows[0]) : null;
}

export async function findBriefByRef(tx: DbTransaction, ref: string): Promise<BriefRow | null> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b where b.ref = ${ref}`;
  return rows[0] ? toBrief(rows[0]) : null;
}

/** The practitioner's reserved or in-progress briefs on an engagement (one-active-brief rule, §4.1 step 1). */
export async function activeBriefsOn(tx: DbTransaction, practitionerId: string, engagementId: string): Promise<BriefRow[]> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b
     where b.practitioner_id = ${practitionerId} and b.engagement_id = ${engagementId} and b.status in ('reserved','in_progress')
     order by b.reserved_at`;
  return rows.map(toBrief);
}

export async function briefsOfPractitioner(tx: DbTransaction, practitionerId: string, statuses: readonly BriefStatus[]): Promise<BriefRow[]> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b
     where b.practitioner_id = ${practitionerId} and b.status = any(${statuses as string[]}) order by b.reserved_at`;
  return rows.map(toBrief);
}

export async function briefsWhere(tx: DbTransaction, where: { engagementId?: string; qualificationAttemptId?: string; calibrationRoundId?: string; itemId?: string; statuses?: readonly BriefStatus[] }): Promise<BriefRow[]> {
  const sql = sqlOf(tx);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(BRIEF_COLUMNS)} from work.briefs b
     where (${where.engagementId ?? null}::uuid is null or b.engagement_id = ${where.engagementId ?? null})
       and (${where.qualificationAttemptId ?? null}::uuid is null or b.qualification_attempt_id = ${where.qualificationAttemptId ?? null})
       and (${where.calibrationRoundId ?? null}::uuid is null or b.calibration_round_id = ${where.calibrationRoundId ?? null})
       and (${where.itemId ?? null}::uuid is null or b.item_id = ${where.itemId ?? null})
       and (${where.statuses ? (where.statuses as string[]) : null}::text[] is null or b.status = any(${where.statuses ? (where.statuses as string[]) : null}))
     order by b.slot_no, b.reserved_at`;
  return rows.map(toBrief);
}

export async function findItem(tx: DbTransaction, itemId: string, lock = false): Promise<ItemRow | null> {
  const sql = sqlOf(tx);
  const rows = lock
    ? await sql<RawRow[]>`select ${sql.unsafe(ITEM_COLUMNS)} from work.items i where i.id = ${itemId} for update`
    : await sql<RawRow[]>`select ${sql.unsafe(ITEM_COLUMNS)} from work.items i where i.id = ${itemId}`;
  return rows[0] ? toItem(rows[0]) : null;
}

/**
 * Candidate items for the next reservation (§4.1 step 3): queued, a slot open, never issued to this practitioner
 * (a brief of theirs that lapsed may be drawn again, §3.3 `returned → reserved`), highest priority first, locked
 * with SKIP LOCKED so two practitioners never take the same slot. Several candidates come back so Protected items
 * the practitioner may not take are skipped, not offered (X12).
 */
export async function lockCandidateItems(w: DbTransaction, poolType: 'engagement' | 'qualification' | 'calibration', poolId: string, practitionerId: string, limit: number): Promise<(ItemRow & { returnedBriefId: string | null })[]> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(ITEM_COLUMNS)},
           (select b.id from work.briefs b where b.item_id = i.id and b.practitioner_id = ${practitionerId}
                and b.status = 'returned' and b.return_cause = 'reservation_expired') as returned_brief_id
      from work.items i
     where i.pool_type = ${poolType} and i.pool_id = ${poolId} and i.status = 'queued'
       and i.authorings_reserved < i.authorings_required
       and not exists (select 1 from work.briefs b where b.item_id = i.id and b.practitioner_id = ${practitionerId}
                         and not (b.status = 'returned' and b.return_cause = 'reservation_expired'))
     order by i.priority desc, i.id
     limit ${limit}
     for update of i skip locked`;
  return rows.map((r) => ({ ...toItem(r), returnedBriefId: (r['returned_brief_id'] as string | null) ?? null }));
}

/** Specific items for issued briefs (qualification, calibration, ceiling), unseen by the practitioner. */
export async function lockItemsById(w: DbTransaction, itemIds: readonly string[]): Promise<ItemRow[]> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`select ${sql.unsafe(ITEM_COLUMNS)} from work.items i where i.id = any(${itemIds as string[]}) order by i.id for update`;
  return rows.map(toItem);
}

export interface NewBrief {
  readonly labOrgId: string | null;
  readonly itemId: string;
  readonly practitionerId: string;
  readonly purpose: BriefRow['purpose'];
  readonly role: BriefRow['role'];
  readonly slotNo: number;
  readonly engagementId: string | null;
  readonly placementId: string | null;
  readonly qualificationAttemptId: string | null;
  readonly calibrationRoundId: string | null;
  readonly briefTypeVersionId: string;
  readonly briefConfigVersionId: string;
  readonly standardVersionId: string;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly rateMinor: string;
  readonly rateUnit: BriefRow['rateUnit'];
  readonly currency: string;
  readonly capSeconds: number | null;
  readonly protectedCategory: string | null;
  readonly reservedAt: Instant;
  readonly reservedUntil: Instant;
}

export async function insertBrief(w: DbTransaction, b: NewBrief): Promise<BriefRow> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    insert into work.briefs as b (ref, lab_org_id, item_id, practitioner_id, purpose, role, slot_no, engagement_id, placement_id,
      qualification_attempt_id, calibration_round_id, brief_type_version_id, brief_config_version_id, standard_version_id,
      estimate_min_seconds, estimate_max_seconds, rate_minor, rate_unit, currency, cap_seconds, protected_category,
      reserved_at, reserved_until, last_activity_at)
    values (app.new_ref('BR'), ${b.labOrgId}, ${b.itemId}, ${b.practitionerId}, ${b.purpose}, ${b.role}, ${b.slotNo}, ${b.engagementId},
      ${b.placementId}, ${b.qualificationAttemptId}, ${b.calibrationRoundId}, ${b.briefTypeVersionId}, ${b.briefConfigVersionId},
      ${b.standardVersionId}, ${b.estimateMinSeconds}, ${b.estimateMaxSeconds}, ${b.rateMinor}::bigint, ${b.rateUnit}, ${b.currency},
      ${b.capSeconds}, ${b.protectedCategory}, ${b.reservedAt}, ${b.reservedUntil}, ${b.reservedAt})
    returning ${sql.unsafe(BRIEF_COLUMNS)}`;
  return toBrief(rows[0] as RawRow);
}

/** A returned brief drawn again is new work and re-pins (§3.3): pins, estimate, rate and reservation re-taken. */
export async function reReserveBrief(w: DbTransaction, briefId: string, b: Omit<NewBrief, 'labOrgId' | 'itemId' | 'practitionerId' | 'purpose' | 'role' | 'slotNo' | 'engagementId' | 'qualificationAttemptId' | 'calibrationRoundId'>): Promise<BriefRow | null> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    update work.briefs b set status = 'reserved', placement_id = ${b.placementId}, brief_type_version_id = ${b.briefTypeVersionId},
           brief_config_version_id = ${b.briefConfigVersionId}, standard_version_id = ${b.standardVersionId},
           estimate_min_seconds = ${b.estimateMinSeconds}, estimate_max_seconds = ${b.estimateMaxSeconds}, rate_minor = ${b.rateMinor}::bigint,
           rate_unit = ${b.rateUnit}, currency = ${b.currency}, cap_seconds = ${b.capSeconds}, protected_category = ${b.protectedCategory},
           reserved_until = ${b.reservedUntil}, last_activity_at = ${b.reservedAt}, returned_at = null, return_cause = null
     where b.id = ${briefId} and b.status = 'returned'
    returning ${sql.unsafe(BRIEF_COLUMNS)}`;
  return rows[0] ? toBrief(rows[0]) : null;
}

/** Column patch for a brief transition (snake_case column → value). */
export type BriefPatch = Partial<Record<
  | 'status' | 'first_opened_at' | 'first_submitted_at' | 'current_submission_id' | 'rework_round' | 'challenge_state' | 'accepted_at'
  | 'returned_at' | 'return_cause' | 'voided_at' | 'void_cause' | 'is_late_offline' | 'reserved_until' | 'reservation_frozen_at'
  | 'last_activity_at',
  string | number | boolean | null
>>;

/** Moves a brief from one of `from` with a patch; null when it was not in one of those statuses (stale caller). */
export async function updateBrief(w: DbTransaction, briefId: string, from: readonly BriefStatus[], patch: BriefPatch): Promise<BriefRow | null> {
  const sql = sqlOf(w);
  const keys = Object.keys(patch) as (keyof BriefPatch)[];
  if (keys.length === 0) return findBrief(w, briefId);
  const rows = await sql<RawRow[]>`
    update work.briefs b set ${sql(patch as Record<string, unknown>, keys as string[])}
     where b.id = ${briefId} and b.status = any(${from as string[]})
    returning ${sql.unsafe(BRIEF_COLUMNS)}`;
  return rows[0] ? toBrief(rows[0]) : null;
}

/** Activity slides the reservation (§4.7): an accepted save or a counting event. Frozen reservations do not slide. */
export async function slideBriefReservation(w: DbTransaction, briefId: string, now: Instant, reservedUntil: Instant): Promise<void> {
  await sqlOf(w)`
    update work.briefs set last_activity_at = ${now},
           reserved_until = case when reservation_frozen_at is null then greatest(reserved_until, ${reservedUntil}::timestamptz) else reserved_until end
     where id = ${briefId} and status in ('reserved','in_progress')`;
}

/** Takes one authoring slot (§3.1 `queued → in_work` when the last open slot is taken). */
export async function takeSlot(w: DbTransaction, itemId: string): Promise<void> {
  await sqlOf(w)`
    update work.items set authorings_reserved = authorings_reserved + 1,
           status = case when authorings_reserved + 1 >= authorings_required and status = 'queued' then 'in_work' else status end
     where id = ${itemId}`;
}

/** Frees a slot (brief returned, skipped, voided, not accepted): `in_work → queued` unless withdrawn. */
export async function freeSlot(w: DbTransaction, itemId: string): Promise<void> {
  await sqlOf(w)`
    update work.items set authorings_reserved = greatest(authorings_reserved - 1, 0),
           status = case when status = 'in_work' then 'queued' else status end
     where id = ${itemId} and status in ('queued','in_work','authored')`;
}

/**
 * A submission completes a slot: reserved −1, submitted +1; the item becomes `authored` when every required
 * authoring is in (§3.1). Returns the item after the update.
 */
export async function completeSlot(w: DbTransaction, itemId: string, releasesReservation: boolean): Promise<ItemRow | null> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    update work.items i set
           authorings_reserved = case when ${releasesReservation} then greatest(i.authorings_reserved - 1, 0) else i.authorings_reserved end,
           authorings_submitted = i.authorings_submitted + 1,
           status = case when i.status in ('queued','in_work') and i.authorings_submitted + 1 >= i.authorings_required then 'authored' else i.status end
     where i.id = ${itemId}
    returning ${sql.unsafe(ITEM_COLUMNS)}`;
  return rows[0] ? toItem(rows[0]) : null;
}

// ---- drafts --------------------------------------------------------------------------------------------------

export interface DraftRow {
  readonly id: string;
  readonly briefId: string;
  readonly practitionerId: string;
  readonly draftRev: number;
  readonly leaseTabId: string | null;
  readonly leaseClaimedAt: Instant | null;
  readonly leaseSeenAt: Instant | null;
  readonly uiState: Record<string, unknown>;
  readonly expiresAt: Instant | null;
}

const toDraft = (r: RawRow): DraftRow => ({
  id: r['id'] as string,
  briefId: r['brief_id'] as string,
  practitionerId: r['practitioner_id'] as string,
  draftRev: Number(r['draft_rev']),
  leaseTabId: (r['lease_tab_id'] as string | null) ?? null,
  leaseClaimedAt: at(r['lease_claimed_at'] as Date | null),
  leaseSeenAt: at(r['lease_seen_at'] as Date | null),
  uiState: (r['ui_state'] as Record<string, unknown>) ?? {},
  expiresAt: at(r['expires_at'] as Date | null),
});

export async function findDraft(tx: DbTransaction, briefId: string, lock = false): Promise<DraftRow | null> {
  const sql = sqlOf(tx);
  const rows = lock
    ? await sql<RawRow[]>`select * from work.brief_drafts where brief_id = ${briefId} for update`
    : await sql<RawRow[]>`select * from work.brief_drafts where brief_id = ${briefId}`;
  return rows[0] ? toDraft(rows[0]) : null;
}

/** Creates the empty draft at reservation (or keeps a retained one); clears a returned draft's expiry. */
export async function ensureDraft(w: DbTransaction, brief: Pick<BriefRow, 'id' | 'labOrgId' | 'practitionerId'>): Promise<DraftRow> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    insert into work.brief_drafts (brief_id, lab_org_id, practitioner_id) values (${brief.id}, ${brief.labOrgId}, ${brief.practitionerId})
    on conflict (brief_id) do update set expires_at = null
    returning *`;
  return toDraft(rows[0] as RawRow);
}

export async function claimLease(w: DbTransaction, briefId: string, tabId: string, now: Instant): Promise<DraftRow | null> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    update work.brief_drafts set lease_tab_id = ${tabId},
           lease_claimed_at = case when lease_tab_id is distinct from ${tabId}::uuid then ${now}::timestamptz else lease_claimed_at end,
           lease_seen_at = ${now}
     where brief_id = ${briefId} returning *`;
  return rows[0] ? toDraft(rows[0]) : null;
}

export async function touchLease(w: DbTransaction, briefId: string, tabId: string, now: Instant): Promise<boolean> {
  const rows = await sqlOf(w)`update work.brief_drafts set lease_seen_at = ${now} where brief_id = ${briefId} and lease_tab_id = ${tabId} returning id`;
  return rows.length > 0;
}

export async function setDraftUiState(w: DbTransaction, briefId: string, uiState: Record<string, unknown>): Promise<void> {
  const sql = sqlOf(w);
  await sql`update work.brief_drafts set ui_state = ${sql.json(uiState as never)} where brief_id = ${briefId}`;
}

export async function setDraftExpiry(w: DbTransaction, briefId: string, expiresAt: Instant | null): Promise<void> {
  await sqlOf(w)`update work.brief_drafts set expires_at = ${expiresAt}, lease_tab_id = null where brief_id = ${briefId}`;
}

export async function deleteDraft(w: DbTransaction, briefId: string): Promise<void> {
  const sql = sqlOf(w);
  await sql`delete from work.brief_draft_answers where brief_id = ${briefId}`;
  await sql`delete from work.brief_drafts where brief_id = ${briefId}`;
}

export interface DraftAnswerRow {
  readonly questionKey: string;
  readonly value: unknown;
  readonly rev: number;
  readonly lastClientOpId: string | null;
  readonly lastWriterTabId: string | null;
  readonly savedAt: Instant;
}

const toAnswer = (r: RawRow): DraftAnswerRow => ({
  questionKey: r['question_key'] as string,
  value: r['value'],
  rev: Number(r['rev']),
  lastClientOpId: (r['last_client_op_id'] as string | null) ?? null,
  lastWriterTabId: (r['last_writer_tab_id'] as string | null) ?? null,
  savedAt: atReq(r['saved_at'] as Date),
});

export async function draftAnswers(tx: DbTransaction, briefId: string): Promise<DraftAnswerRow[]> {
  const rows = await sqlOf(tx)<RawRow[]>`
    select question_key, value, rev, last_client_op_id, last_writer_tab_id, saved_at from work.brief_draft_answers where brief_id = ${briefId} order by question_key`;
  return rows.map(toAnswer);
}

export async function draftAnswer(tx: DbTransaction, briefId: string, questionKey: string, lock = false): Promise<DraftAnswerRow | null> {
  const sql = sqlOf(tx);
  const rows = lock
    ? await sql<RawRow[]>`select question_key, value, rev, last_client_op_id, last_writer_tab_id, saved_at from work.brief_draft_answers where brief_id = ${briefId} and question_key = ${questionKey} for update`
    : await sql<RawRow[]>`select question_key, value, rev, last_client_op_id, last_writer_tab_id, saved_at from work.brief_draft_answers where brief_id = ${briefId} and question_key = ${questionKey}`;
  return rows[0] ? toAnswer(rows[0]) : null;
}

/**
 * Compare-and-set of one answer (§4.2 rule 2): applies only when the stored rev equals `baseRev` (0 = no row yet).
 * Returns the new rev, or null when the row moved (a conflict to report, never a silent overwrite, I16).
 */
export async function casAnswer(
  w: DbTransaction,
  a: { draftId: string; briefId: string; questionKey: string; baseRev: number; value: unknown; schemaVersion: number; opId: string; tabId: string; clientSavedAt: Instant | null; now: Instant },
): Promise<{ rev: number; savedAt: Instant } | null> {
  const sql = sqlOf(w);
  if (a.baseRev === 0) {
    const rows = await sql<{ rev: number; saved_at: Date }[]>`
      insert into work.brief_draft_answers (brief_draft_id, brief_id, question_key, value, value_schema_version, rev, last_client_op_id,
                                            last_writer_tab_id, client_saved_at, saved_at)
      values (${a.draftId}, ${a.briefId}, ${a.questionKey}, ${sql.json(a.value as never)}, ${a.schemaVersion}, 1, ${a.opId}, ${a.tabId},
              ${a.clientSavedAt}, ${a.now})
      on conflict (brief_id, question_key) do nothing
      returning rev, saved_at`;
    return rows[0] ? { rev: Number(rows[0].rev), savedAt: atReq(rows[0].saved_at) } : null;
  }
  const rows = await sql<{ rev: number; saved_at: Date }[]>`
    update work.brief_draft_answers set value = ${sql.json(a.value as never)}, value_schema_version = ${a.schemaVersion}, rev = rev + 1,
           last_client_op_id = ${a.opId}, last_writer_tab_id = ${a.tabId}, client_saved_at = ${a.clientSavedAt}, saved_at = ${a.now}
     where brief_id = ${a.briefId} and question_key = ${a.questionKey} and rev = ${a.baseRev}
    returning rev, saved_at`;
  return rows[0] ? { rev: Number(rows[0].rev), savedAt: atReq(rows[0].saved_at) } : null;
}

export async function bumpDraftRev(w: DbTransaction, briefId: string, tabId: string, now: Instant): Promise<number> {
  const rows = await sqlOf(w)<{ draft_rev: string }[]>`
    update work.brief_drafts set draft_rev = draft_rev + 1, lease_seen_at = ${now} where brief_id = ${briefId} and lease_tab_id = ${tabId}
    returning draft_rev`;
  return Number(rows[0]?.draft_rev ?? 0);
}

/** Seeds a rework draft from the latest submission's answers (§4.6 step 7), one answer row per question. */
export async function seedDraftFromAnswers(w: DbTransaction, draftId: string, briefId: string, answers: Readonly<Record<string, unknown>>, schemaVersion: number, tabId: string, now: Instant): Promise<void> {
  const sql = sqlOf(w);
  await sql`delete from work.brief_draft_answers where brief_id = ${briefId}`;
  for (const [questionKey, value] of Object.entries(answers)) {
    await sql`
      insert into work.brief_draft_answers (brief_draft_id, brief_id, question_key, value, value_schema_version, rev, last_writer_tab_id, saved_at)
      values (${draftId}, ${briefId}, ${questionKey}, ${sql.json(value as never)}, ${schemaVersion}, 1, ${tabId}, ${now})`;
  }
}

export async function submissionAnswers(tx: DbTransaction, submissionId: string): Promise<Record<string, unknown> | null> {
  const rows = await sqlOf(tx)<{ answers: Record<string, unknown> }[]>`select answers from work.submission_payloads where submission_id = ${submissionId}`;
  return rows[0]?.answers ?? null;
}

export interface SubmissionRow {
  readonly id: string;
  readonly briefId: string;
  readonly labOrgId: string | null;
  readonly practitionerId: string;
  readonly revisionNo: number;
  readonly kind: 'initial' | 'rework';
  readonly supersedesSubmissionId: string | null;
  readonly reworkReviewId: string | null;
  readonly briefTypeVersionId: string;
  readonly briefConfigVersionId: string;
  readonly standardVersionId: string;
  readonly answersSha256: string;
  readonly clauseCitationIds: readonly string[];
  readonly attested: boolean;
  readonly submittedAt: Instant;
  readonly clientSubmittedAt: Instant | null;
  readonly isOfflineQueued: boolean;
  readonly idempotencyKey: string;
  readonly loggedSecondsAtSubmit: number;
  readonly workSessionId: string;
}

const toSubmission = (r: RawRow): SubmissionRow => ({
  id: r['id'] as string,
  briefId: r['brief_id'] as string,
  labOrgId: (r['lab_org_id'] as string | null) ?? null,
  practitionerId: r['practitioner_id'] as string,
  revisionNo: Number(r['revision_no']),
  kind: r['kind'] as SubmissionRow['kind'],
  supersedesSubmissionId: (r['supersedes_submission_id'] as string | null) ?? null,
  reworkReviewId: (r['rework_review_id'] as string | null) ?? null,
  briefTypeVersionId: r['brief_type_version_id'] as string,
  briefConfigVersionId: r['brief_config_version_id'] as string,
  standardVersionId: r['standard_version_id'] as string,
  answersSha256: String(r['answers_sha256']).trim(),
  clauseCitationIds: (r['clause_citation_ids'] as string[] | null) ?? [],
  attested: r['attested_at'] !== null,
  submittedAt: atReq(r['submitted_at'] as Date),
  clientSubmittedAt: at(r['client_submitted_at'] as Date | null),
  isOfflineQueued: Boolean(r['is_offline_queued']),
  idempotencyKey: r['idempotency_key'] as string,
  loggedSecondsAtSubmit: Number(r['logged_seconds_at_submit']),
  workSessionId: r['work_session_id'] as string,
});

export async function findSubmission(tx: DbTransaction, submissionId: string): Promise<SubmissionRow | null> {
  const rows = await sqlOf(tx)<RawRow[]>`select * from work.submissions where id = ${submissionId}`;
  return rows[0] ? toSubmission(rows[0]) : null;
}

export async function findSubmissionByIdempotencyKey(tx: DbTransaction, key: string): Promise<SubmissionRow | null> {
  const rows = await sqlOf(tx)<RawRow[]>`select * from work.submissions where idempotency_key = ${key}`;
  return rows[0] ? toSubmission(rows[0]) : null;
}

export async function submissionsOfBrief(tx: DbTransaction, briefId: string): Promise<SubmissionRow[]> {
  const rows = await sqlOf(tx)<RawRow[]>`select * from work.submissions where brief_id = ${briefId} order by revision_no`;
  return rows.map(toSubmission);
}

/** `work.insert_submission` (15 §4.6 step 3): revision order, payload with the matching hash; idempotent per key. */
export async function insertSubmission(w: DbTransaction, p: Record<string, unknown>): Promise<string> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`select work.insert_submission(${sql.json(p as never)}) as id`;
  return rows[0]?.id as string;
}
