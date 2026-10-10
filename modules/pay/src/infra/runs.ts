/** SQL for pay runs, items, exceptions, payout attempts and statements (17 §2.2.5, §2.2.6). */
import type { AttemptStatus, ItemStatus, RunStatus } from '../domain/types';
import { civilReq, iso, isoReq, q, type Tx } from './db';

export interface RunRow {
  readonly id: string;
  readonly kind: 'scheduled' | 'ad_hoc';
  readonly cycleId: string | null;
  readonly adHocPurpose: string | null;
  readonly scheduledPayOn: string;
  readonly sendNotBeforeAt: string;
  readonly status: RunStatus;
  readonly inputsSha256: string | null;
  readonly readyBy: string | null;
  readonly approvedBy: string | null;
  readonly wasLate: boolean;
  readonly lateBusinessDays: number;
  readonly checks: Record<string, unknown>;
  readonly funding: Record<string, unknown>[];
  readonly totals: { currency: string; amountMinor: string }[];
  readonly itemCount: number;
  readonly readyAt: string | null;
  readonly approvedAt: string | null;
  readonly approvalDrId: string | null;
  readonly sentAt: string | null;
  readonly settledAt: string | null;
  readonly slaClockId: string | null;
}

type RawRun = { id: string; kind: RunRow['kind']; cycle_id: string | null; ad_hoc_purpose: string | null; scheduled_pay_on: Date; send_not_before_at: Date; status: RunStatus; inputs_sha256: string | null; ready_by: string | null; approved_by: string | null; was_late: boolean; late_business_days: number; checks: Record<string, unknown>; funding: Record<string, unknown>[]; totals: { currency: string; amountMinor: string }[]; item_count: number; ready_at: Date | null; approved_at: Date | null; approval_dr_id: string | null; sent_at: Date | null; settled_at: Date | null; sla_clock_id: string | null };

function mapRun(r: RawRun): RunRow {
  return { id: r.id, kind: r.kind, cycleId: r.cycle_id, adHocPurpose: r.ad_hoc_purpose, scheduledPayOn: civilReq(r.scheduled_pay_on), sendNotBeforeAt: isoReq(r.send_not_before_at), status: r.status, inputsSha256: r.inputs_sha256, readyBy: r.ready_by, approvedBy: r.approved_by, wasLate: r.was_late, lateBusinessDays: r.late_business_days, checks: r.checks, funding: r.funding, totals: r.totals, itemCount: r.item_count, readyAt: iso(r.ready_at), approvedAt: iso(r.approved_at), approvalDrId: r.approval_dr_id, sentAt: iso(r.sent_at), settledAt: iso(r.settled_at), slaClockId: r.sla_clock_id };
}

const RUN_COLS = 'id, kind, cycle_id, ad_hoc_purpose, scheduled_pay_on, send_not_before_at, status, inputs_sha256, ready_by, approved_by, was_late, late_business_days, checks, funding, totals, item_count, ready_at, approved_at, approval_dr_id, sent_at, settled_at, sla_clock_id';

export async function getRun(tx: Tx, id: string, forUpdate = false): Promise<RunRow | null> {
  const rows = await q(tx).unsafe<RawRun[]>(`select ${RUN_COLS} from pay.pay_runs where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? mapRun(rows[0]) : null;
}

export async function runForCycle(tx: Tx, cycleId: string): Promise<RunRow | null> {
  const rows = await q(tx).unsafe<RawRun[]>(`select ${RUN_COLS} from pay.pay_runs where cycle_id = $1 and kind = 'scheduled'`, [cycleId]);
  return rows[0] ? mapRun(rows[0]) : null;
}

export async function runsWhere(tx: Tx, where: string, params: readonly unknown[]): Promise<RunRow[]> {
  const rows = await q(tx).unsafe<RawRun[]>(`select ${RUN_COLS} from pay.pay_runs where ${where}`, params as never[]);
  return rows.map(mapRun);
}

export interface ItemRow {
  readonly id: string;
  readonly payRunId: string;
  readonly practitionerId: string;
  readonly payoutMethodId: string | null;
  readonly providerAccountId: string | null;
  readonly currency: string;
  readonly creditMinor: bigint;
  readonly debitMinor: bigint;
  readonly netMinor: bigint;
  readonly lineCount: number;
  readonly status: ItemStatus;
  readonly exclusionReason: string | null;
}

type RawItem = { id: string; pay_run_id: string; practitioner_id: string; payout_method_id: string | null; provider_account_id: string | null; currency: string; credit_minor: string; debit_minor: string; net_amount_minor: string; line_count: number; status: ItemStatus; exclusion_reason: string | null };

function mapItem(r: RawItem): ItemRow {
  return { id: r.id, payRunId: r.pay_run_id, practitionerId: r.practitioner_id, payoutMethodId: r.payout_method_id, providerAccountId: r.provider_account_id, currency: r.currency.trim(), creditMinor: BigInt(r.credit_minor), debitMinor: BigInt(r.debit_minor), netMinor: BigInt(r.net_amount_minor), lineCount: r.line_count, status: r.status, exclusionReason: r.exclusion_reason };
}

const ITEM_COLS = 'id, pay_run_id, practitioner_id, payout_method_id, provider_account_id, currency, credit_minor::text, debit_minor::text, net_amount_minor::text, line_count, status, exclusion_reason';

export async function itemsOfRun(tx: Tx, runId: string): Promise<ItemRow[]> {
  const rows = await q(tx).unsafe<RawItem[]>(`select ${ITEM_COLS} from pay.pay_run_items where pay_run_id = $1 order by practitioner_id, currency`, [runId]);
  return rows.map(mapItem);
}

export async function getItem(tx: Tx, id: string): Promise<ItemRow | null> {
  const rows = await q(tx).unsafe<RawItem[]>(`select ${ITEM_COLS} from pay.pay_run_items where id = $1`, [id]);
  return rows[0] ? mapItem(rows[0]) : null;
}

export async function itemLineIds(tx: Tx, itemId: string): Promise<string[]> {
  const rows = await q(tx)<{ pay_line_id: string }[]>`select pay_line_id from pay.pay_run_item_lines where pay_run_item_id = ${itemId} order by pay_line_id`;
  return rows.map((r) => r.pay_line_id);
}

export interface AttemptRow {
  readonly id: string;
  readonly payRunItemId: string;
  readonly attemptNo: number;
  readonly idempotencyKey: string;
  readonly providerAccountId: string;
  readonly rail: string;
  readonly providerObjectType: 'stripe_transfer' | 'stripe_outbound_payment' | 'wise_transfer';
  readonly providerTransferRef: string | null;
  readonly providerPayoutRef: string | null;
  readonly ourReference: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly status: AttemptStatus;
  readonly failureCode: string | null;
  readonly failureClass: string | null;
  readonly nextRetryAt: string | null;
  readonly inTransitAt: string | null;
  readonly paidAt: string | null;
  readonly updatedAt: string;
}

type RawAttempt = { id: string; pay_run_item_id: string; attempt_no: number; idempotency_key: string; provider_account_id: string; rail: string; provider_object_type: AttemptRow['providerObjectType']; provider_transfer_ref: string | null; provider_payout_ref: string | null; our_reference: string; amount_minor: string; currency: string; status: AttemptStatus; failure_code: string | null; failure_class: string | null; next_retry_at: Date | null; in_transit_at: Date | null; paid_at: Date | null; updated_at: Date };

function mapAttempt(r: RawAttempt): AttemptRow {
  return { id: r.id, payRunItemId: r.pay_run_item_id, attemptNo: r.attempt_no, idempotencyKey: r.idempotency_key, providerAccountId: r.provider_account_id, rail: r.rail, providerObjectType: r.provider_object_type, providerTransferRef: r.provider_transfer_ref, providerPayoutRef: r.provider_payout_ref, ourReference: r.our_reference, amountMinor: BigInt(r.amount_minor), currency: r.currency.trim(), status: r.status, failureCode: r.failure_code, failureClass: r.failure_class, nextRetryAt: iso(r.next_retry_at), inTransitAt: iso(r.in_transit_at), paidAt: iso(r.paid_at), updatedAt: isoReq(r.updated_at) };
}

const ATTEMPT_COLS = 'id, pay_run_item_id, attempt_no, idempotency_key, provider_account_id, rail, provider_object_type, provider_transfer_ref, provider_payout_ref, our_reference, amount_minor::text, currency, status, failure_code, failure_class, next_retry_at, in_transit_at, paid_at, updated_at';

export async function attemptsWhere(tx: Tx, where: string, params: readonly unknown[]): Promise<AttemptRow[]> {
  const rows = await q(tx).unsafe<RawAttempt[]>(`select ${ATTEMPT_COLS} from pay.payout_attempts where ${where}`, params as never[]);
  return rows.map(mapAttempt);
}

export async function getAttempt(tx: Tx, id: string, forUpdate = false): Promise<AttemptRow | null> {
  const rows = await q(tx).unsafe<RawAttempt[]>(`select ${ATTEMPT_COLS} from pay.payout_attempts where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? mapAttempt(rows[0]) : null;
}

export async function insertAttemptEvent(w: Tx, e: { attemptId: string; from: AttemptStatus | null; to: AttemptStatus; source: 'command' | 'webhook' | 'poll' | 'reconciliation'; providerEventRef: string | null; journalEntryId: string | null; occurredAt: string; webhookInboxId?: string | null }): Promise<boolean> {
  const rows = await q(w)<{ id: string }[]>`
    insert into pay.payout_attempt_events (payout_attempt_id, from_status, to_status, source, webhook_inbox_id, provider_event_ref, journal_entry_id, occurred_at)
    values (${e.attemptId}, ${e.from}, ${e.to}, ${e.source}, ${e.webhookInboxId ?? null}, ${e.providerEventRef}, ${e.journalEntryId}, ${e.occurredAt})
    on conflict (payout_attempt_id, provider_event_ref) where provider_event_ref is not null do nothing returning id`;
  return rows.length > 0;
}

export async function providerEventSeen(tx: Tx, attemptId: string, providerEventRef: string): Promise<boolean> {
  const rows = await q(tx)<{ n: number }[]>`select count(*)::int as n from pay.payout_attempt_events where payout_attempt_id = ${attemptId} and provider_event_ref = ${providerEventRef}`;
  return (rows[0]?.n ?? 0) > 0;
}

// ---- Writes (writer_pay) ----------------------------------------------------------------------------------------

export interface NewRun {
  readonly id: string;
  readonly kind: 'scheduled' | 'ad_hoc';
  readonly cycleId: string | null;
  readonly adHocPurpose: string | null;
  readonly scheduledPayOn: string;
  readonly sendNotBeforeAt: string;
}

export async function insertRun(w: Tx, r: NewRun): Promise<void> {
  await q(w)`insert into pay.pay_runs (id, kind, cycle_id, ad_hoc_purpose, scheduled_pay_on, send_not_before_at)
    values (${r.id}, ${r.kind}, ${r.cycleId}, ${r.adHocPurpose}, ${r.scheduledPayOn}, ${r.sendNotBeforeAt})`;
}

export async function setRunDraft(w: Tx, runId: string, d: { inputsSha256: string; checks: Record<string, unknown>; funding: Record<string, unknown>[]; totals: Record<string, unknown>[]; itemCount: number; preparedAt: string; slaClockId?: string | null }): Promise<void> {
  const sql = q(w);
  await sql`update pay.pay_runs set status = case when status = 'ready' then 'draft' else status end, prepared_at = ${d.preparedAt}::timestamptz,
    inputs_sha256 = ${d.inputsSha256}, checks = ${sql.json(d.checks as never)}, funding = ${sql.json(d.funding as never)},
    totals = ${sql.json(d.totals as never)}, item_count = ${d.itemCount},
    sla_clock_id = coalesce(${d.slaClockId ?? null}, sla_clock_id)
    where id = ${runId}`;
}

export async function setRunStatus(w: Tx, runId: string, status: RunStatus, extra: Record<string, unknown> = {}): Promise<void> {
  const sql = q(w);
  const cols = Object.entries(extra).map(([k, v]) => sql`, ${sql(k)} = ${v as never}`);
  await sql`update pay.pay_runs set status = ${status}${cols.length ? sql`${cols.reduce((a, b) => sql`${a}${b}`)}` : sql``} where id = ${runId}`;
}

export async function deleteItem(w: Tx, itemId: string): Promise<void> {
  await q(w)`delete from pay.pay_run_items where id = ${itemId} and status in ('proposed','excluded')`;
}

export interface UpsertItem {
  readonly id: string;
  readonly payRunId: string;
  readonly practitionerId: string;
  readonly payoutMethodId: string | null;
  readonly providerAccountId: string | null;
  readonly currency: string;
  readonly creditMinor: bigint;
  readonly debitMinor: bigint;
  readonly netMinor: bigint;
  readonly lineCount: number;
  readonly status: 'proposed' | 'excluded';
  readonly exclusionReason: string | null;
}

export async function insertItem(w: Tx, i: UpsertItem): Promise<string> {
  const rows = await q(w)<{ id: string }[]>`
    insert into pay.pay_run_items (id, pay_run_id, practitioner_id, payout_method_id, provider_account_id, currency,
      credit_minor, debit_minor, net_amount_minor, line_count, status, exclusion_reason)
    values (${i.id}, ${i.payRunId}, ${i.practitionerId}, ${i.payoutMethodId}, ${i.providerAccountId}, ${i.currency},
      ${i.creditMinor.toString()}, ${i.debitMinor.toString()}, ${i.netMinor.toString()}, ${i.lineCount}, ${i.status}, ${i.exclusionReason})
    on conflict (pay_run_id, practitioner_id, currency, coalesce(payout_method_id, '00000000-0000-0000-0000-000000000000'::uuid))
      do update set provider_account_id = excluded.provider_account_id, credit_minor = excluded.credit_minor,
        debit_minor = excluded.debit_minor, net_amount_minor = excluded.net_amount_minor, line_count = excluded.line_count,
        status = excluded.status, exclusion_reason = excluded.exclusion_reason
      where pay.pay_run_items.status in ('proposed','excluded')
    returning id`;
  if (rows[0]) return rows[0].id;
  const existing = await q(w)<{ id: string }[]>`select id from pay.pay_run_items where pay_run_id = ${i.payRunId} and practitioner_id = ${i.practitionerId} and currency = ${i.currency} and coalesce(payout_method_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${i.payoutMethodId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`;
  return (existing[0] as { id: string }).id;
}

export async function moveItem(w: Tx, itemId: string, status: ItemStatus): Promise<void> {
  await q(w)`update pay.pay_run_items set status = ${status} where id = ${itemId}`;
}

export async function insertItemLine(w: Tx, l: { payRunItemId: string; payLineId: string; amountMinor: bigint; direction: 'credit' | 'debit' }): Promise<void> {
  await q(w)`insert into pay.pay_run_item_lines (pay_run_item_id, pay_line_id, amount_minor, direction)
    values (${l.payRunItemId}, ${l.payLineId}, ${l.amountMinor.toString()}, ${l.direction})
    on conflict (pay_run_item_id, pay_line_id) do nothing`;
}

export interface ExceptionRow {
  readonly id: string;
  readonly payRunId: string;
  readonly payRunItemId: string | null;
  readonly payLineId: string | null;
  readonly exceptionType: string;
  readonly severity: 'blocking' | 'warning';
  readonly status: 'open' | 'resolved';
  readonly resolution: string | null;
  readonly resolutionNote: string | null;
  readonly resolvedBy: string | null;
}

type RawException = { id: string; pay_run_id: string; pay_run_item_id: string | null; pay_line_id: string | null; exception_type: string; severity: 'blocking' | 'warning'; status: 'open' | 'resolved'; resolution: string | null; resolution_note: string | null; resolved_by: string | null };

function mapException(r: RawException): ExceptionRow {
  return { id: r.id, payRunId: r.pay_run_id, payRunItemId: r.pay_run_item_id, payLineId: r.pay_line_id, exceptionType: r.exception_type, severity: r.severity, status: r.status, resolution: r.resolution, resolutionNote: r.resolution_note, resolvedBy: r.resolved_by };
}

export async function exceptionsOfRun(tx: Tx, runId: string): Promise<ExceptionRow[]> {
  const rows = await q(tx)<RawException[]>`select id, pay_run_id, pay_run_item_id, pay_line_id, exception_type, severity, status, resolution, resolution_note, resolved_by from pay.pay_run_exceptions where pay_run_id = ${runId} order by severity, exception_type`;
  return rows.map(mapException);
}

export async function getException(tx: Tx, id: string, forUpdate = false): Promise<ExceptionRow | null> {
  const rows = await q(tx).unsafe<RawException[]>(`select id, pay_run_id, pay_run_item_id, pay_line_id, exception_type, severity, status, resolution, resolution_note, resolved_by from pay.pay_run_exceptions where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return rows[0] ? mapException(rows[0]) : null;
}

export async function upsertException(w: Tx, e: { payRunId: string; payRunItemId: string | null; payLineId: string | null; exceptionType: string; severity: 'blocking' | 'warning' }): Promise<void> {
  await q(w)`insert into pay.pay_run_exceptions (pay_run_id, pay_run_item_id, pay_line_id, exception_type, severity)
    values (${e.payRunId}, ${e.payRunItemId}, ${e.payLineId}, ${e.exceptionType}, ${e.severity})
    on conflict (pay_run_id, exception_type, coalesce(pay_line_id, pay_run_item_id, '00000000-0000-0000-0000-000000000000'::uuid)) do nothing`;
}

export async function resolveException(w: Tx, id: string, r: { resolution: string; resolvedBy: string | null; resolutionDrId: string | null; resolutionNote: string | null; resolvedAt: string }): Promise<void> {
  await q(w)`update pay.pay_run_exceptions set status = 'resolved', resolution = ${r.resolution}, resolved_by = ${r.resolvedBy},
    resolved_at = ${r.resolvedAt}::timestamptz, resolution_dr_id = ${r.resolutionDrId}, resolution_note = ${r.resolutionNote} where id = ${id} and status = 'open'`;
}

export async function insertAttempt(w: Tx, a: { id: string; payRunItemId: string; attemptNo: number; idempotencyKey: string; providerAccountId: string; rail: string; providerObjectType: AttemptRow['providerObjectType']; ourReference: string; amountMinor: bigint; currency: string }): Promise<void> {
  await q(w)`insert into pay.payout_attempts (id, pay_run_item_id, attempt_no, idempotency_key, provider_account_id, rail, provider_object_type, our_reference, amount_minor, currency)
    values (${a.id}, ${a.payRunItemId}, ${a.attemptNo}, ${a.idempotencyKey}, ${a.providerAccountId}, ${a.rail}, ${a.providerObjectType}, ${a.ourReference}, ${a.amountMinor.toString()}, ${a.currency})`;
}

export async function updateAttempt(w: Tx, id: string, fields: Record<string, unknown>): Promise<void> {
  const sql = q(w);
  const sets = Object.entries(fields).map(([k, v]) => sql`${sql(k)} = ${v as never}`);
  if (sets.length === 0) return;
  await sql`update pay.payout_attempts set ${sets.reduce((a, b) => sql`${a}, ${b}`)} where id = ${id}`;
}

export async function lastAttempt(tx: Tx, payRunItemId: string): Promise<AttemptRow | null> {
  const rows = await q(tx).unsafe<RawAttempt[]>(`select ${ATTEMPT_COLS} from pay.payout_attempts where pay_run_item_id = $1 order by attempt_no desc limit 1`, [payRunItemId]);
  return rows[0] ? mapAttempt(rows[0]) : null;
}

export async function runItemLineRows(tx: Tx, itemId: string): Promise<{ payLineId: string; amountMinor: bigint; direction: 'credit' | 'debit' }[]> {
  const rows = await q(tx)<{ pay_line_id: string; amount_minor: string; direction: 'credit' | 'debit' }[]>`select pay_line_id, amount_minor::text, direction from pay.pay_run_item_lines where pay_run_item_id = ${itemId} order by pay_line_id`;
  return rows.map((r) => ({ payLineId: r.pay_line_id, amountMinor: BigInt(r.amount_minor), direction: r.direction }));
}
