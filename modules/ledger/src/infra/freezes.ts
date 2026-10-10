/**
 * SQL for the quarterly cycle (20 §2.2, §3.5, §3.8): quarter freezes, sign-offs and shortfall notes.
 */
import type { DbTransaction } from '@pantheons/kernel';
import type { SignoffRole, SignoffRow } from '../domain/checklist';
import { iso, sql } from './sql';

export interface FreezeRow {
  id: string;
  quarter: string;
  period_start: string;
  period_end: string;
  status: 'open' | 'computing' | 'in_review' | 'frozen';
  settle_on: string;
  due_on: string;
  method_version_id: string | null;
  current_run_id: string | null;
  as_of: string | null;
  check_all_metrics_present: boolean;
  check_dq_blocking_passed: boolean;
  check_breaches_explained: boolean;
  check_definitions_noted: boolean;
  check_shortfalls_written: boolean;
  snapshot_sha256: string | null;
  public_snapshot_sha256: string | null;
  frozen_at: string | null;
  frozen_by: string | null;
  decision_record_id: string | null;
  lock_version: number;
}

const FREEZE_COLS = `id, quarter, period_start::text as period_start, period_end::text as period_end, status, settle_on::text as settle_on,
  due_on::text as due_on, method_version_id, current_run_id, as_of, check_all_metrics_present, check_dq_blocking_passed, check_breaches_explained,
  check_definitions_noted, check_shortfalls_written, snapshot_sha256, public_snapshot_sha256, frozen_at, frozen_by, decision_record_id, lock_version`;

function freeze(r: unknown): FreezeRow {
  const row = r as FreezeRow;
  return { ...row, as_of: iso(row.as_of), frozen_at: iso(row.frozen_at) };
}

export async function findFreeze(tx: DbTransaction, id: string): Promise<FreezeRow | null> {
  const rows = await sql(tx).unsafe(`select ${FREEZE_COLS} from ledger.quarter_freezes where id = $1`, [id]);
  return rows[0] ? freeze(rows[0]) : null;
}

export async function findFreezeByQuarter(tx: DbTransaction, quarter: string): Promise<FreezeRow | null> {
  const rows = await sql(tx).unsafe(`select ${FREEZE_COLS} from ledger.quarter_freezes where quarter = $1`, [quarter]);
  return rows[0] ? freeze(rows[0]) : null;
}

export async function listFreezes(tx: DbTransaction, statuses?: readonly FreezeRow['status'][]): Promise<FreezeRow[]> {
  const rows = await sql(tx).unsafe(`select ${FREEZE_COLS} from ledger.quarter_freezes where ($1::text[] is null or status = any ($1::text[])) order by quarter desc`, [(statuses ?? null) as never]);
  return rows.map(freeze);
}

export async function insertFreeze(w: DbTransaction, f: { quarter: string; periodStart: string; periodEnd: string; settleOn: string; dueOn: string }): Promise<FreezeRow | null> {
  const rows = await sql(w).unsafe(
    `insert into ledger.quarter_freezes (quarter, period_start, period_end, settle_on, due_on) values ($1, $2::date, $3::date, $4::date, $5::date)
     on conflict (quarter) do nothing returning ${FREEZE_COLS}`,
    [f.quarter, f.periodStart, f.periodEnd, f.settleOn, f.dueOn],
  );
  return rows[0] ? freeze(rows[0]) : null;
}

export async function startComputing(w: DbTransaction, id: string, from: readonly FreezeRow['status'][], runId: string, asOf: string, methodVersionId: string): Promise<FreezeRow | null> {
  const rows = await sql(w).unsafe(
    `update ledger.quarter_freezes set status = 'computing', current_run_id = $3, as_of = $4::timestamptz, method_version_id = $5,
        check_all_metrics_present = false, check_dq_blocking_passed = false, check_breaches_explained = false, check_definitions_noted = false,
        check_shortfalls_written = false, lock_version = lock_version + 1
      where id = $1 and status = any ($2::text[]) returning ${FREEZE_COLS}`,
    [id, from as never, runId, asOf, methodVersionId],
  );
  return rows[0] ? freeze(rows[0]) : null;
}

export async function setChecklist(
  w: DbTransaction,
  id: string,
  toInReview: boolean,
  c: { allMetricsPresent: boolean; dqBlockingPassed: boolean; breachesExplained: boolean; definitionsNoted: boolean; shortfallsWritten: boolean },
): Promise<FreezeRow | null> {
  const rows = await sql(w).unsafe(
    `update ledger.quarter_freezes set status = case when $2 then 'in_review' else status end,
        check_all_metrics_present = $3, check_dq_blocking_passed = $4, check_breaches_explained = $5, check_definitions_noted = $6,
        check_shortfalls_written = $7, lock_version = lock_version + 1
      where id = $1 and status = any (case when $2 then array['computing'] else array['in_review'] end) returning ${FREEZE_COLS}`,
    [id, toInReview, c.allMetricsPresent, c.dqBlockingPassed, c.breachesExplained, c.definitionsNoted, c.shortfallsWritten],
  );
  return rows[0] ? freeze(rows[0]) : null;
}

export async function markFrozen(w: DbTransaction, id: string, h: { snapshot: string; publicSnapshot: string; userId: string; drId: string }): Promise<FreezeRow | null> {
  const rows = await sql(w).unsafe(
    `update ledger.quarter_freezes set status = 'frozen', snapshot_sha256 = $2, public_snapshot_sha256 = $3, frozen_at = now(), frozen_by = $4,
        decision_record_id = $5, lock_version = lock_version + 1
      where id = $1 and status = 'in_review' returning ${FREEZE_COLS}`,
    [id, h.snapshot, h.publicSnapshot, h.userId, h.drId],
  );
  return rows[0] ? freeze(rows[0]) : null;
}

export async function listSignoffs(tx: DbTransaction, freezeId: string): Promise<(SignoffRow & { id: string; comment: string | null })[]> {
  const rows = await sql(tx)<{ id: string; computation_run_id: string; signoff_role: SignoffRole; user_id: string; decision: 'approved' | 'rejected'; comment: string | null; recorded_at: Date }[]>`
    select id, computation_run_id, signoff_role, user_id, decision, comment, recorded_at from ledger.freeze_signoffs
     where quarter_freeze_id = ${freezeId} order by recorded_at`;
  return rows.map((r) => ({ id: r.id, computationRunId: r.computation_run_id, role: r.signoff_role, userId: r.user_id, decision: r.decision, comment: r.comment, recordedAt: iso(r.recorded_at)! }));
}

export async function insertSignoff(w: DbTransaction, s: { freezeId: string; runId: string; role: SignoffRole; userId: string; decision: 'approved' | 'rejected'; comment: string | null }): Promise<string> {
  const rows = await sql(w)<{ id: string }[]>`
    insert into ledger.freeze_signoffs (quarter_freeze_id, computation_run_id, signoff_role, user_id, decision, comment)
    values (${s.freezeId}, ${s.runId}, ${s.role}, ${s.userId}, ${s.decision}, ${s.comment}) returning id`;
  return rows[0]!.id;
}

export interface ShortfallRow {
  id: string;
  quarter_freeze_id: string;
  metric_definition_id: string;
  status: 'draft' | 'approved';
  body_md: string;
  what_changes: string;
  author_id: string;
  approved_by: string | null;
  approved_at: string | null;
  lock_version: number;
}

const NOTE_COLS = 'id, quarter_freeze_id, metric_definition_id, status, body_md, what_changes, author_id, approved_by, approved_at, lock_version';

function note(r: unknown): ShortfallRow {
  const row = r as ShortfallRow;
  return { ...row, approved_at: iso(row.approved_at) };
}

export async function listShortfallNotes(tx: DbTransaction, freezeId: string): Promise<ShortfallRow[]> {
  const rows = await sql(tx).unsafe(`select ${NOTE_COLS} from ledger.shortfall_notes where quarter_freeze_id = $1`, [freezeId]);
  return rows.map(note);
}

export async function findShortfallNote(tx: DbTransaction, id: string): Promise<ShortfallRow | null> {
  const rows = await sql(tx).unsafe(`select ${NOTE_COLS} from ledger.shortfall_notes where id = $1`, [id]);
  return rows[0] ? note(rows[0]) : null;
}

export async function upsertShortfallNote(w: DbTransaction, n: { freezeId: string; metricId: string; body: string; whatChanges: string; authorId: string }): Promise<ShortfallRow> {
  const rows = await sql(w).unsafe(
    `insert into ledger.shortfall_notes (quarter_freeze_id, metric_definition_id, body_md, what_changes, author_id)
     values ($1,$2,$3,$4,$5)
     on conflict (quarter_freeze_id, metric_definition_id) do update set body_md = excluded.body_md, what_changes = excluded.what_changes,
        author_id = excluded.author_id, status = 'draft', approved_by = null, approved_at = null, lock_version = ledger.shortfall_notes.lock_version + 1
     returning ${NOTE_COLS}`,
    [n.freezeId, n.metricId, n.body, n.whatChanges, n.authorId],
  );
  return note(rows[0]);
}

export async function approveShortfallNote(w: DbTransaction, id: string, approverId: string): Promise<ShortfallRow | null> {
  const rows = await sql(w).unsafe(
    `update ledger.shortfall_notes set status = 'approved', approved_by = $2, approved_at = now(), lock_version = lock_version + 1
      where id = $1 and status = 'draft' and author_id <> $2 returning ${NOTE_COLS}`,
    [id, approverId],
  );
  return rows[0] ? note(rows[0]) : null;
}
