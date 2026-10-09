/**
 * SQL for the Decision Record chain (18 §2.2 chain tables, §3.6, §4.7; 31 §6.4–§6.5). One function per statement,
 * run in the transaction it is given (`sqlOf(tx)`): reads as the actor's role (system jobs read through the
 * `__select__system` policies), writes inside `ctx.asWriter('standing')`.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { ChainDayRow, DrRow } from '../domain/chain';

export interface ChainDayFull extends ChainDayRow {
  readonly id: string;
  readonly sealed_at: string;
  readonly first_dr_id: string | null;
  readonly last_dr_id: string | null;
  readonly hash_version: number;
}

export interface AnchorRow {
  readonly id: string;
  readonly chain_day_id: string;
  readonly provider: 'freetsa_rfc3161' | 'opentimestamps';
  readonly attempt_no: number;
  readonly status: 'requested' | 'granted' | 'pending_confirmation' | 'confirmed' | 'failed';
  readonly receipt_sha256: string | null;
  readonly provider_time: string | null;
  readonly failure_reason: string | null;
  readonly recorded_at: string;
}

const DAY_COLUMNS = `id, to_char(chain_day, 'YYYY-MM-DD') as chain_day, dr_count, first_dr_id, last_dr_id, last_row_sha256::text as last_row_sha256,
  prev_day_root_sha256::text as prev_day_root_sha256, day_root_sha256::text as day_root_sha256, status, hash_version,
  to_char(sealed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as sealed_at`;

export async function lastSealedDay(tx: DbTransaction): Promise<string | null> {
  const rows = await sqlOf(tx)<{ d: string | null }[]>`select to_char(max(chain_day), 'YYYY-MM-DD') as d from standing.decision_chain_days`;
  return rows[0]?.d ?? null;
}

export async function earliestDrDay(tx: DbTransaction): Promise<string | null> {
  const rows = await sqlOf(tx)<{ d: string | null }[]>`select to_char(min(chain_day), 'YYYY-MM-DD') as d from standing.decision_records`;
  return rows[0]?.d ?? null;
}

/** `standing.seal_chain_day` (kernel SQL, writer_standing): idempotent per day, takes the DR insert lock. */
export async function sealDay(writer: DbTransaction, chainDay: string, graceMinutes: number): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`select standing.seal_chain_day(${chainDay}::date, ${graceMinutes}) as id`;
  const id = rows[0]?.id;
  if (!id) throw new Error('standing.seal_chain_day returned no id');
  return id;
}

export async function chainDay(tx: DbTransaction, day: string): Promise<ChainDayFull | null> {
  const rows = await sqlOf(tx).unsafe<ChainDayFull[]>(`select ${DAY_COLUMNS} from standing.decision_chain_days where chain_day = $1::date`, [day]);
  return rows[0] ?? null;
}

export async function chainDaysByStatus(tx: DbTransaction, statuses: readonly string[], limit: number): Promise<ChainDayFull[]> {
  return sqlOf(tx).unsafe<ChainDayFull[]>(
    `select ${DAY_COLUMNS} from standing.decision_chain_days where status = any($1::text[]) order by chain_day limit $2`,
    [statuses as string[], limit],
  );
}

export async function sealedDays(tx: DbTransaction): Promise<string[]> {
  const rows = await sqlOf(tx)<{ d: string }[]>`select to_char(chain_day, 'YYYY-MM-DD') as d from standing.decision_chain_days order by chain_day`;
  return rows.map((r) => r.d);
}

export async function previousDayRoot(tx: DbTransaction, day: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ r: string }[]>`select day_root_sha256::text as r from standing.decision_chain_days where chain_day = ${day}::date - 1`;
  return rows[0]?.r ?? null;
}

export async function setDayStatus(writer: DbTransaction, dayId: string, from: string, to: string): Promise<boolean> {
  const rows = await sqlOf(writer)`update standing.decision_chain_days set status = ${to} where id = ${dayId} and status = ${from} returning id`;
  return rows.length === 1;
}

export async function anchorsFor(tx: DbTransaction, dayId: string): Promise<AnchorRow[]> {
  return sqlOf(tx)<AnchorRow[]>`
    select id, chain_day_id, provider, attempt_no, status, receipt_sha256::text as receipt_sha256,
           to_char(provider_time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as provider_time, failure_reason,
           to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as recorded_at
      from standing.decision_chain_anchors where chain_day_id = ${dayId} order by recorded_at, attempt_no`;
}

export async function insertAnchor(
  writer: DbTransaction,
  a: { chainDayId: string; provider: string; attemptNo: number; status: string; receiptSha256: string | null; providerTime: string | null; failureReason: string | null; recordedBy: string | null },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into standing.decision_chain_anchors (chain_day_id, provider, attempt_no, status, receipt_sha256, provider_time, failure_reason, recorded_by)
    values (${a.chainDayId}, ${a.provider}, ${a.attemptNo}, ${a.status}, ${a.receiptSha256}, ${a.providerTime}, ${a.failureReason}, ${a.recordedBy})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function insertReceipt(writer: DbTransaction, anchorId: string, receipt: Uint8Array): Promise<string> {
  const sql = sqlOf(writer);
  const rows = await sql<{ sha: string }[]>`
    insert into standing.decision_chain_receipts (anchor_id, receipt, receipt_sha256)
    values (${anchorId}, ${Buffer.from(receipt)}, encode(sha256(${Buffer.from(receipt)}), 'hex'))
    returning receipt_sha256::text as sha`;
  return (rows[0] as { sha: string }).sha;
}

/** The latest receipt of a provider for a day (for upgrades and receipt checks). */
export async function latestReceipt(tx: DbTransaction, dayId: string, provider: string): Promise<{ anchorId: string; attemptNo: number; status: string; receipt: Uint8Array } | null> {
  const rows = await sqlOf(tx)<{ anchor_id: string; attempt_no: number; status: string; receipt: Buffer }[]>`
    select a.id as anchor_id, a.attempt_no, a.status, r.receipt
      from standing.decision_chain_anchors a join standing.decision_chain_receipts r on r.anchor_id = a.id
     where a.chain_day_id = ${dayId} and a.provider = ${provider}
     order by a.recorded_at desc, a.id desc limit 1`;
  const row = rows[0];
  return row ? { anchorId: row.anchor_id, attemptNo: row.attempt_no, status: row.status, receipt: new Uint8Array(row.receipt) } : null;
}

/** `standing.verify_chain_day` (in-database verifier, 31 §6.5 without receipts). */
export async function verifyDayInDb(tx: DbTransaction, day: string): Promise<{ result: string; first_bad_dr_id: string | null; checked_rows: number }> {
  const rows = await sqlOf(tx)<{ result: string; first_bad_dr_id: string | null; checked_rows: number }[]>`select * from standing.verify_chain_day(${day}::date)`;
  return rows[0] ?? { result: 'gap', first_bad_dr_id: null, checked_rows: 0 };
}

export async function insertVerification(writer: DbTransaction, v: { chainDayId: string; runKind: string; result: string; firstBadDrId: string | null; checkedRows: number; verifierVersion: string }): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into standing.decision_chain_verifications (chain_day_id, run_kind, result, first_bad_dr_id, checked_rows, verifier_version)
    values (${v.chainDayId}, ${v.runKind}, ${v.result}, ${v.firstBadDrId}, ${v.checkedRows}, ${v.verifierVersion}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function latestVerification(tx: DbTransaction, dayId: string): Promise<{ run_kind: string; result: string; first_bad_dr_id: string | null; checked_rows: number; recorded_at: string } | null> {
  const rows = await sqlOf(tx)<{ run_kind: string; result: string; first_bad_dr_id: string | null; checked_rows: number; recorded_at: string }[]>`
    select run_kind, result, first_bad_dr_id, checked_rows, to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as recorded_at
      from standing.decision_chain_verifications where chain_day_id = ${dayId} order by recorded_at desc limit 1`;
  return rows[0] ?? null;
}

/** DR rows of a day in the verifier's text form (31 §6.3: recorded_at with microseconds). */
export async function drRowsOfDay(tx: DbTransaction, day: string): Promise<DrRow[]> {
  return sqlOf(tx)<DrRow[]>`
    select id, ref, to_char(chain_day, 'YYYY-MM-DD') as chain_day, chain_seq, hash_version, prev_sha256::text as prev_sha256,
           row_sha256::text as row_sha256, action, producer_module, reason_code, reason_code_version_no, actor_kind, actor_user_id::text,
           actor_role, actor_field_id::text, system_job, api_key_id::text, proposed_by_rule_id, proposed_by_rule_version,
           authorised_by_dr_id::text, second_approver_user_id::text, second_approver_role, subject_type, subject_id::text,
           subject_practitioner_id::text, lab_org_id::text, case_type, case_id::text, reasoning_sha256::text as reasoning_sha256,
           snapshot_sha256::text as snapshot_sha256, snapshot_template_version_id::text, snapshot_channel, commitments,
           review_route_type, review_sla_code, reverses_dr_id::text, reversal_kind, facts, facts_schema_version, command_name,
           command_execution_id::text, to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as recorded_at
      from standing.decision_records where chain_day = ${day}::date order by chain_seq`;
}

export async function bytesSha256(tx: DbTransaction, bytes: Uint8Array): Promise<string> {
  const rows = await sqlOf(tx)<{ h: string }[]>`select encode(sha256(${Buffer.from(bytes)}), 'hex') as h`;
  return (rows[0] as { h: string }).h;
}
