/**
 * SQL for Record settings, descriptions, entries and visibilities (19 §2.2). One function per statement; reads run in
 * the caller's role (RLS), writes take a writer_record transaction.
 */
import type { DbTransaction } from '@pantheons/kernel';
import { day, iso, sql } from './sql';

export interface SettingsRow {
  id: string;
  practitioner_id: string;
  record_ref: string;
  default_visibility: 'private' | 'link' | 'public';
  public_sections: string[];
  show_hours: boolean;
  show_review_summaries_publicly: boolean;
  hidden_credential_ids: string[];
  pause_new_public_sharing: boolean;
  pause_reason_account_review_id: string | null;
  pause_started_at: string | null;
  updated_at: string;
  lock_version: number;
}

const SETTINGS_COLUMNS = `id, practitioner_id, record_ref, default_visibility, public_sections, show_hours, show_review_summaries_publicly,
  hidden_credential_ids, pause_new_public_sharing, pause_reason_account_review_id, pause_started_at, updated_at, lock_version`;

export async function findSettings(tx: DbTransaction, practitionerId: string): Promise<SettingsRow | null> {
  const rows = await sql(tx).unsafe(`select ${SETTINGS_COLUMNS} from record.record_settings where practitioner_id = $1`, [practitionerId]);
  const r = rows[0] as unknown as SettingsRow | undefined;
  return r ? { ...r, updated_at: iso(r.updated_at)!, pause_started_at: iso(r.pause_started_at) } : null;
}

/** Settings are created on first need with a fresh RC- reference (19 §2.2). */
export async function ensureSettings(w: DbTransaction, practitionerId: string): Promise<SettingsRow> {
  await sql(w)`insert into record.record_settings (practitioner_id, record_ref)
               values (${practitionerId}, app.new_ref('RC')) on conflict (practitioner_id) do nothing`;
  return (await findSettings(w, practitionerId))!;
}

export async function updateSettings(
  w: DbTransaction,
  practitionerId: string,
  lockVersion: number,
  patch: Partial<Pick<SettingsRow, 'default_visibility' | 'public_sections' | 'show_hours' | 'show_review_summaries_publicly' | 'hidden_credential_ids'>>,
): Promise<boolean> {
  const s = sql(w);
  const rows = await s`update record.record_settings set
      default_visibility = coalesce(${patch.default_visibility ?? null}, default_visibility),
      public_sections = coalesce(${patch.public_sections ?? null}::text[], public_sections),
      show_hours = coalesce(${patch.show_hours ?? null}, show_hours),
      show_review_summaries_publicly = coalesce(${patch.show_review_summaries_publicly ?? null}, show_review_summaries_publicly),
      hidden_credential_ids = coalesce(${patch.hidden_credential_ids ?? null}::uuid[], hidden_credential_ids)
    where practitioner_id = ${practitionerId} and lock_version = ${lockVersion} returning id`;
  return rows.length === 1;
}

export async function setSharingPause(w: DbTransaction, practitionerId: string, accountReviewId: string | null): Promise<void> {
  await sql(w)`update record.record_settings
                  set pause_new_public_sharing = ${accountReviewId !== null}, pause_reason_account_review_id = ${accountReviewId},
                      pause_started_at = case when ${accountReviewId}::uuid is null then null else coalesce(pause_started_at, now()) end
                where practitioner_id = ${practitionerId}`;
}

// ---- Descriptions ----------------------------------------------------------------------------------------------

export interface DescriptionRow {
  id: string;
  lab_org_id: string;
  engagement_id: string;
  version_no: number;
  kind: 'sector_default' | 'client_description';
  status: 'proposed' | 'approved' | 'declined' | 'lapsed' | 'superseded';
  title: string;
  sector_label: string;
  scope_note: string | null;
  named_credit_allowed: boolean;
  client_display_name: string | null;
  proposed_by_user_id: string | null;
  decided_at: string | null;
  decline_note: string | null;
  approval_due_on: string | null;
  updated_at: string;
  lock_version: number;
}

const DESCRIPTION_COLUMNS = `id, lab_org_id, engagement_id, version_no, kind, status, title, sector_label, scope_note, named_credit_allowed,
  client_display_name, proposed_by_user_id, decided_at, decline_note, approval_due_on::text as approval_due_on, updated_at, lock_version`;

function description(r: unknown): DescriptionRow {
  const row = r as DescriptionRow;
  return { ...row, decided_at: iso(row.decided_at), updated_at: iso(row.updated_at)!, approval_due_on: day(row.approval_due_on) };
}

export async function findDescription(tx: DbTransaction, id: string): Promise<DescriptionRow | null> {
  const rows = await sql(tx).unsafe(`select ${DESCRIPTION_COLUMNS} from record.record_descriptions where id = $1`, [id]);
  return rows[0] ? description(rows[0]) : null;
}

export async function findEffectiveDescription(tx: DbTransaction, engagementId: string): Promise<DescriptionRow | null> {
  const rows = await sql(tx).unsafe(
    `select ${DESCRIPTION_COLUMNS} from record.record_descriptions where engagement_id = $1 and status = 'approved' order by version_no desc limit 1`,
    [engagementId],
  );
  return rows[0] ? description(rows[0]) : null;
}

export async function findPendingProposal(tx: DbTransaction, engagementId: string): Promise<DescriptionRow | null> {
  const rows = await sql(tx).unsafe(`select ${DESCRIPTION_COLUMNS} from record.record_descriptions where engagement_id = $1 and status = 'proposed'`, [engagementId]);
  return rows[0] ? description(rows[0]) : null;
}

export async function listDescriptionsForEngagements(tx: DbTransaction, labOrgId: string, engagementIds: readonly string[] | null): Promise<DescriptionRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${DESCRIPTION_COLUMNS} from record.record_descriptions
      where lab_org_id = $1 and ($2::uuid[] is null or engagement_id = any ($2::uuid[]))
      order by engagement_id, version_no desc`,
    [labOrgId, engagementIds as never],
  );
  return rows.map(description);
}

export async function nextDescriptionVersion(tx: DbTransaction, labOrgId: string, engagementId: string): Promise<number> {
  const rows = await sql(tx)<{ n: number }[]>`select coalesce(max(version_no), 0)::int + 1 as n from record.record_descriptions
                                            where lab_org_id = ${labOrgId} and engagement_id = ${engagementId}`;
  return rows[0]!.n;
}

export async function insertDescription(
  w: DbTransaction,
  d: {
    labOrgId: string;
    engagementId: string;
    versionNo: number;
    kind: DescriptionRow['kind'];
    status: 'proposed' | 'approved';
    title: string;
    sectorLabel: string;
    scopeNote: string | null;
    namedCreditAllowed: boolean;
    clientDisplayName: string | null;
    proposedByUserId: string | null;
    decidedByUserId?: string | null;
    decisionDrId?: string | null;
    approvalDueOn: string | null;
  },
): Promise<DescriptionRow> {
  const rows = await sql(w).unsafe(
    `insert into record.record_descriptions (lab_org_id, engagement_id, version_no, kind, status, title, sector_label, scope_note,
       named_credit_allowed, client_display_name, proposed_by_user_id, decided_by_user_id, decided_at, decision_dr_id, approval_due_on)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, case when $13::uuid is null then null else now() end, $13, $14)
     returning ${DESCRIPTION_COLUMNS}`,
    [d.labOrgId, d.engagementId, d.versionNo, d.kind, d.status, d.title, d.sectorLabel, d.scopeNote, d.namedCreditAllowed, d.clientDisplayName,
      d.proposedByUserId, d.decidedByUserId ?? null, d.decisionDrId ?? null, d.approvalDueOn] as never[],
  );
  return description(rows[0]);
}

export async function decideDescription(
  w: DbTransaction,
  id: string,
  expectedLock: number | null,
  to: 'approved' | 'declined' | 'lapsed' | 'superseded',
  decision: { userId: string | null; drId: string | null; declineNote?: string | null },
): Promise<boolean> {
  const rows = await sql(w)`update record.record_descriptions
      set status = ${to},
          decided_by_user_id = case when ${to} in ('approved','declined') then ${decision.userId} else decided_by_user_id end,
          decided_at = case when ${to} in ('approved','declined','lapsed') then now() else decided_at end,
          decision_dr_id = case when ${to} in ('approved','declined') then ${decision.drId} else decision_dr_id end,
          decline_note = case when ${to} = 'declined' then ${decision.declineNote ?? null} else decline_note end
    where id = ${id} and (${expectedLock}::int is null or lock_version = ${expectedLock})
      and status = case when ${to} = 'superseded' then 'approved' else 'proposed' end
    returning id`;
  return rows.length === 1;
}

export async function listLapsableProposals(tx: DbTransaction, today: string, limit: number): Promise<DescriptionRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${DESCRIPTION_COLUMNS} from record.record_descriptions where status = 'proposed' and approval_due_on < $1::date order by approval_due_on limit $2`,
    [today, limit],
  );
  return rows.map(description);
}

export async function listProposalsDueSoon(tx: DbTransaction, onOrBefore: string): Promise<DescriptionRow[]> {
  const rows = await sql(tx).unsafe(`select ${DESCRIPTION_COLUMNS} from record.record_descriptions where status = 'proposed' and approval_due_on <= $1::date`, [onOrBefore]);
  return rows.map(description);
}

// ---- Entries ---------------------------------------------------------------------------------------------------

export interface EntryRow {
  id: string;
  lineage_id: string;
  version_no: number;
  practitioner_id: string;
  entry_type: 'engagement' | 'qualification' | 'level' | 'reference_letter';
  status: 'in_progress' | 'final' | 'superseded';
  source_type: 'placement' | 'qualification_result' | 'level_assignment' | 'reference_letter';
  source_id: string;
  field_id: string | null;
  engagement_id: string | null;
  record_description_id: string | null;
  description_state: 'pending_client' | 'resolved' | null;
  role: string | null;
  started_on: string | null;
  ended_on: string | null;
  facts: Record<string, unknown>;
  supersedes_id: string | null;
  superseded_by_id: string | null;
  supersede_reason: string | null;
  finalised_at: string | null;
  created_at: string;
  lock_version: number;
}

const ENTRY_COLUMNS = `id, lineage_id, version_no, practitioner_id, entry_type, status, source_type, source_id, field_id, engagement_id,
  record_description_id, description_state, role, started_on::text as started_on, ended_on::text as ended_on, facts, supersedes_id,
  superseded_by_id, supersede_reason, finalised_at, created_at, lock_version`;

function entry(r: unknown): EntryRow {
  const row = r as EntryRow;
  return { ...row, finalised_at: iso(row.finalised_at), created_at: iso(row.created_at)!, started_on: day(row.started_on), ended_on: day(row.ended_on) };
}

export async function findEntry(tx: DbTransaction, id: string): Promise<EntryRow | null> {
  const rows = await sql(tx).unsafe(`select ${ENTRY_COLUMNS} from record.record_entries where id = $1`, [id]);
  return rows[0] ? entry(rows[0]) : null;
}

export async function findEntryBySource(tx: DbTransaction, sourceType: EntryRow['source_type'], sourceId: string): Promise<EntryRow | null> {
  const rows = await sql(tx).unsafe(
    `select ${ENTRY_COLUMNS} from record.record_entries where source_type = $1 and source_id = $2 and status <> 'superseded' order by version_no desc limit 1`,
    [sourceType, sourceId],
  );
  return rows[0] ? entry(rows[0]) : null;
}

/** The current (non-superseded) version of a lineage. */
export async function findCurrentVersion(tx: DbTransaction, lineageId: string): Promise<EntryRow | null> {
  const rows = await sql(tx).unsafe(`select ${ENTRY_COLUMNS} from record.record_entries where lineage_id = $1 and status <> 'superseded'`, [lineageId]);
  return rows[0] ? entry(rows[0]) : null;
}

export async function listCurrentEntries(tx: DbTransaction, practitionerId: string): Promise<EntryRow[]> {
  const rows = await sql(tx).unsafe(
    `select ${ENTRY_COLUMNS} from record.record_entries where practitioner_id = $1 and status <> 'superseded'
      order by coalesce(started_on, finalised_at::date, created_at::date) desc, lineage_id`,
    [practitionerId],
  );
  return rows.map(entry);
}

export async function listAllVersions(tx: DbTransaction, practitionerId: string): Promise<EntryRow[]> {
  const rows = await sql(tx).unsafe(`select ${ENTRY_COLUMNS} from record.record_entries where practitioner_id = $1 order by lineage_id, version_no`, [practitionerId]);
  return rows.map(entry);
}

export async function listEntriesForEngagement(tx: DbTransaction, engagementId: string): Promise<EntryRow[]> {
  const rows = await sql(tx).unsafe(`select ${ENTRY_COLUMNS} from record.record_entries where engagement_id = $1 and status <> 'superseded'`, [engagementId]);
  return rows.map(entry);
}

export async function listInProgressEntries(tx: DbTransaction, limit: number): Promise<EntryRow[]> {
  const rows = await sql(tx).unsafe(`select ${ENTRY_COLUMNS} from record.record_entries where status = 'in_progress' order by created_at limit $1`, [limit]);
  return rows.map(entry);
}

export interface NewEntry {
  id: string;
  lineageId: string;
  versionNo: number;
  practitionerId: string;
  entryType: EntryRow['entry_type'];
  status: 'in_progress' | 'final';
  sourceType: EntryRow['source_type'];
  sourceId: string;
  fieldId: string | null;
  engagementId: string | null;
  recordDescriptionId: string | null;
  descriptionState: EntryRow['description_state'];
  role: string | null;
  startedOn: string | null;
  endedOn: string | null;
  facts: Record<string, unknown>;
  supersedesId: string | null;
  supersedeReason: string | null;
  supersedeDrId: string | null;
}

export async function insertEntry(w: DbTransaction, e: NewEntry): Promise<EntryRow> {
  const s = sql(w);
  const rows = await s.unsafe(
    `insert into record.record_entries (id, lineage_id, version_no, practitioner_id, entry_type, status, source_type, source_id, field_id,
       engagement_id, record_description_id, description_state, role, started_on, ended_on, facts, supersedes_id, supersede_reason,
       supersede_dr_id, finalised_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::date,$15::date,$16::jsonb,$17,$18,$19, case when $6 = 'final' then now() end)
     returning ${ENTRY_COLUMNS}`,
    [e.id, e.lineageId, e.versionNo, e.practitionerId, e.entryType, e.status, e.sourceType, e.sourceId, e.fieldId, e.engagementId,
      e.recordDescriptionId, e.descriptionState, e.role, e.startedOn, e.endedOn, JSON.stringify(e.facts), e.supersedesId, e.supersedeReason,
      e.supersedeDrId] as never[],
  );
  return entry(rows[0]);
}

export async function refreshInProgressFacts(w: DbTransaction, id: string, lockVersion: number, facts: Record<string, unknown>): Promise<boolean> {
  const rows = await sql(w)`update record.record_entries set facts = ${sql(w).json(facts as never)}
                             where id = ${id} and status = 'in_progress' and lock_version = ${lockVersion} returning id`;
  return rows.length === 1;
}

export async function finaliseInProgress(
  w: DbTransaction,
  id: string,
  patch: { facts: Record<string, unknown>; endedOn: string | null; recordDescriptionId: string | null; descriptionState: 'pending_client' | 'resolved'; role: string | null; startedOn: string | null },
): Promise<EntryRow | null> {
  const rows = await sql(w).unsafe(
    `update record.record_entries set status = 'final', facts = $2::jsonb, ended_on = $3::date, record_description_id = $4,
        description_state = $5, role = coalesce($6, role), started_on = coalesce($7::date, started_on), finalised_at = now()
      where id = $1 and status = 'in_progress' returning ${ENTRY_COLUMNS}`,
    [id, JSON.stringify(patch.facts), patch.endedOn, patch.recordDescriptionId, patch.descriptionState, patch.role, patch.startedOn] as never[],
  );
  return rows[0] ? entry(rows[0]) : null;
}

export async function markSuperseded(w: DbTransaction, id: string, supersededById: string): Promise<boolean> {
  const rows = await sql(w)`update record.record_entries set status = 'superseded', superseded_by_id = ${supersededById}
                             where id = ${id} and status = 'final' returning id`;
  return rows.length === 1;
}

// ---- Visibilities ----------------------------------------------------------------------------------------------

export interface VisibilityRow {
  lineage_id: string;
  practitioner_id: string;
  visibility: 'private' | 'link' | 'public';
  show_client_name: boolean;
  show_outcome_reason: boolean;
  show_hours: boolean;
  lock_version: number;
}

export async function findVisibility(tx: DbTransaction, lineageId: string): Promise<VisibilityRow | null> {
  const rows = await sql(tx)<VisibilityRow[]>`select lineage_id, practitioner_id, visibility, show_client_name, show_outcome_reason, show_hours, lock_version
                                             from record.entry_visibilities where lineage_id = ${lineageId}`;
  return rows[0] ?? null;
}

export async function listVisibilities(tx: DbTransaction, practitionerId: string): Promise<VisibilityRow[]> {
  return sql(tx)<VisibilityRow[]>`select lineage_id, practitioner_id, visibility, show_client_name, show_outcome_reason, show_hours, lock_version
                                  from record.entry_visibilities where practitioner_id = ${practitionerId}`;
}

export async function insertVisibility(w: DbTransaction, practitionerId: string, lineageId: string, visibility: VisibilityRow['visibility']): Promise<void> {
  await sql(w)`insert into record.entry_visibilities (practitioner_id, lineage_id, visibility)
               values (${practitionerId}, ${lineageId}, ${visibility}) on conflict (lineage_id) do nothing`;
}

export async function updateVisibility(
  w: DbTransaction,
  lineageId: string,
  lockVersion: number,
  v: { visibility: VisibilityRow['visibility']; showClientName: boolean; showOutcomeReason: boolean; showHours: boolean },
): Promise<boolean> {
  const rows = await sql(w)`update record.entry_visibilities
      set visibility = ${v.visibility}, show_client_name = ${v.showClientName}, show_outcome_reason = ${v.showOutcomeReason}, show_hours = ${v.showHours}
    where lineage_id = ${lineageId} and lock_version = ${lockVersion} returning lineage_id`;
  return rows.length === 1;
}

/** C13: switch the client name off on every lineage bound to an engagement whose named credit was withdrawn. */
export async function clearClientNameForEngagement(w: DbTransaction, engagementId: string): Promise<void> {
  await sql(w)`update record.entry_visibilities v set show_client_name = false
                 where v.show_client_name and v.lineage_id in (select e.lineage_id from record.record_entries e where e.engagement_id = ${engagementId})`;
}

/** profile.credential.withdrawn: a withdrawn credential leaves every owner's hidden list (19 §5.4). */
export async function removeHiddenCredential(w: DbTransaction, credentialId: string): Promise<number> {
  const rows = await sql(w)`update record.record_settings set hidden_credential_ids = array_remove(hidden_credential_ids, ${credentialId}::uuid)
                             where ${credentialId}::uuid = any (hidden_credential_ids) returning id`;
  return rows.length;
}
