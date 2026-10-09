/**
 * The Decision Record chain in TypeScript (31 §6.3, §6.5; 18 §2.2): the canonical serialisation, hash version 1,
 * the day root and the verification algorithm. The same functions back the verify job's cross-check, the
 * auditor export and the proposed offline verifier. Pure: hashing goes through an injected `Sha256Hex`.
 */

/** sha256 of the UTF-8 bytes of a string, lowercase hex. */
export type Sha256Hex = (text: string) => Promise<string>;

export const GENESIS_PREFIX = 'pantheons-dr-genesis:';
export const ZERO_ROOT = '0'.repeat(64);
const US = '\u001f';
const NULL_MARK = '\\N';

/** One DR row as the verifier reads it: every column as text (timestamps already in canonical form). */
export interface DrRow {
  readonly id: string;
  readonly ref: string;
  readonly chain_day: string;
  readonly chain_seq: number;
  readonly hash_version: number;
  readonly prev_sha256: string;
  readonly row_sha256: string;
  readonly action: string;
  readonly producer_module: string;
  readonly reason_code: string;
  readonly reason_code_version_no: number;
  readonly actor_kind: string;
  readonly actor_user_id: string | null;
  readonly actor_role: string | null;
  readonly actor_field_id: string | null;
  readonly system_job: string | null;
  readonly api_key_id: string | null;
  readonly proposed_by_rule_id: string | null;
  readonly proposed_by_rule_version: string | null;
  readonly authorised_by_dr_id: string | null;
  readonly second_approver_user_id: string | null;
  readonly second_approver_role: string | null;
  readonly subject_type: string;
  readonly subject_id: string;
  readonly subject_practitioner_id: string | null;
  readonly lab_org_id: string | null;
  readonly case_type: string | null;
  readonly case_id: string | null;
  readonly reasoning_sha256: string;
  readonly snapshot_sha256: string | null;
  readonly snapshot_template_version_id: string | null;
  readonly snapshot_channel: string | null;
  readonly commitments: readonly string[];
  readonly review_route_type: string | null;
  readonly review_sla_code: string | null;
  readonly reverses_dr_id: string | null;
  readonly reversal_kind: string | null;
  readonly facts: unknown;
  readonly facts_schema_version: number;
  readonly command_name: string;
  readonly command_execution_id: string;
  /** ISO 8601 UTC with microseconds, `YYYY-MM-DDTHH:MM:SS.ffffffZ`. */
  readonly recorded_at: string;
}

export interface ChainDayRow {
  readonly chain_day: string;
  readonly dr_count: number;
  readonly last_row_sha256: string;
  readonly prev_day_root_sha256: string;
  readonly day_root_sha256: string;
  readonly status: string;
}

export type VerifyResultCode = 'ok' | 'row_mismatch' | 'day_root_mismatch' | 'anchor_mismatch' | 'gap';
export interface VerifyResult {
  readonly result: VerifyResultCode;
  readonly firstBadDrId: string | null;
  readonly checkedRows: number;
}

/** RFC 8785 JSON Canonicalization Scheme (keys in UTF-16 code-unit order, ECMAScript number form). */
export function jcs(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError('JCS: non-finite number');
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => jcs(v)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${jcs(v)}`).join(',')}}`;
  }
  throw new TypeError(`JCS: unsupported ${typeof value}`);
}

/** Commitments sorted by number, comma-joined (31 §6.3). */
export function commitmentsCanonical(commitments: readonly string[]): string {
  return [...commitments].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).join(',');
}

const t = (v: string | number | null): string => (v === null ? NULL_MARK : String(v));

/** `standing.dr_canonical_v1` (31 §6.3, normative). */
export function canonicalV1(r: DrRow): string {
  return [
    t(r.hash_version), t(r.ref), t(r.chain_day), t(r.chain_seq), t(r.action), t(r.producer_module), t(r.reason_code),
    t(r.reason_code_version_no), t(r.actor_kind), t(r.actor_user_id), t(r.actor_role), t(r.actor_field_id), t(r.system_job),
    t(r.api_key_id), t(r.proposed_by_rule_id), t(r.proposed_by_rule_version), t(r.authorised_by_dr_id),
    t(r.second_approver_user_id), t(r.second_approver_role), t(r.subject_type), t(r.subject_id), t(r.subject_practitioner_id),
    t(r.lab_org_id), t(r.case_type), t(r.case_id), t(r.reasoning_sha256), t(r.snapshot_sha256), t(r.snapshot_template_version_id),
    t(r.snapshot_channel), commitmentsCanonical(r.commitments), t(r.review_route_type), t(r.review_sla_code), t(r.reverses_dr_id),
    t(r.reversal_kind), jcs(r.facts), t(r.facts_schema_version), t(r.command_name), t(r.command_execution_id), t(r.recorded_at),
  ].join(US);
}

export function genesisInput(chainDay: string): string {
  return `${GENESIS_PREFIX}${chainDay}`;
}

export function dayRootInput(prevDayRoot: string, chainDay: string, drCount: number, lastRow: string): string {
  return `${prevDayRoot}${chainDay}${drCount}${lastRow}`;
}

/**
 * 31 §6.5 `verifyDay` without the receipt checks (anchors are checked separately by `verifyAnchorImprint`).
 * `prevDayRoot` is the previous sealed day's root, or 64 zeros for the first sealed day.
 */
export async function verifyDay(sha: Sha256Hex, day: ChainDayRow, rows: readonly DrRow[], prevDayRoot: string): Promise<VerifyResult> {
  let prev = await sha(genesisInput(day.chain_day));
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i] as DrRow;
    if (r.chain_day !== day.chain_day || r.chain_seq !== i + 1) return { result: 'gap', firstBadDrId: r.id, checkedRows: i };
    if (r.hash_version !== 1 || r.prev_sha256 !== prev) return { result: 'row_mismatch', firstBadDrId: r.id, checkedRows: i };
    if ((await sha(prev + canonicalV1(r))) !== r.row_sha256) return { result: 'row_mismatch', firstBadDrId: r.id, checkedRows: i };
    prev = r.row_sha256;
  }
  if (rows.length !== day.dr_count || prev !== day.last_row_sha256) {
    return { result: 'gap', firstBadDrId: rows.at(-1)?.id ?? null, checkedRows: rows.length };
  }
  if (day.prev_day_root_sha256 !== prevDayRoot) return { result: 'day_root_mismatch', firstBadDrId: null, checkedRows: rows.length };
  const root = await sha(dayRootInput(prevDayRoot, day.chain_day, day.dr_count, day.last_row_sha256));
  if (root !== day.day_root_sha256) return { result: 'day_root_mismatch', firstBadDrId: null, checkedRows: rows.length };
  return { result: 'ok', firstBadDrId: null, checkedRows: rows.length };
}

// ---- Scheduling ------------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** UTC calendar day of an instant (epoch ms). */
export function utcDay(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

/**
 * The days `SealChainDay` must seal now, oldest first (31 §6.4): from the day after the last sealed day (or the
 * earliest day holding a DR, or yesterday when the chain is empty) through the last day that ended at least
 * `graceMinutes` ago. Capped so one run never does unbounded work; the next run continues.
 */
export function daysToSeal(args: { lastSealed: string | null; earliestDrDay: string | null; nowMs: number; graceMinutes: number; max: number }): string[] {
  const latestSealable = utcDay(args.nowMs - args.graceMinutes * 60_000 - DAY_MS);
  const yesterday = addDays(utcDay(args.nowMs), -1);
  let from = args.lastSealed !== null ? addDays(args.lastSealed, 1) : (args.earliestDrDay ?? yesterday);
  if (args.lastSealed === null && args.earliestDrDay !== null && args.earliestDrDay > yesterday) from = args.earliestDrDay;
  const out: string[] = [];
  for (let d = from; d <= latestSealable && out.length < args.max; d = addDays(d, 1)) out.push(d);
  return out;
}

/** The days the daily verification covers: yesterday plus `sample` distinct earlier sealed days chosen by `pick`. */
export function daysToVerify(args: { sealedDays: readonly string[]; yesterday: string; sample: number; pick: (n: number) => number }): { day: string; runKind: 'daily' | 'sample' }[] {
  const out: { day: string; runKind: 'daily' | 'sample' }[] = [];
  if (args.sealedDays.includes(args.yesterday)) out.push({ day: args.yesterday, runKind: 'daily' });
  const pool = args.sealedDays.filter((d) => d < args.yesterday);
  for (let i = 0; i < args.sample && pool.length > 0; i += 1) {
    const [d] = pool.splice(args.pick(pool.length) % pool.length, 1);
    if (d) out.push({ day: d, runKind: 'sample' });
  }
  return out;
}
