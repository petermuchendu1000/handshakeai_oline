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
  readonly checks: Record<string, unknown>;
  readonly funding: Record<string, unknown>[];
  readonly slaClockId: string | null;
}

type RawRun = { id: string; kind: RunRow['kind']; cycle_id: string | null; ad_hoc_purpose: string | null; scheduled_pay_on: Date; send_not_before_at: Date; status: RunStatus; inputs_sha256: string | null; ready_by: string | null; approved_by: string | null; was_late: boolean; checks: Record<string, unknown>; funding: Record<string, unknown>[]; sla_clock_id: string | null };

function mapRun(r: RawRun): RunRow {
  return { id: r.id, kind: r.kind, cycleId: r.cycle_id, adHocPurpose: r.ad_hoc_purpose, scheduledPayOn: civilReq(r.scheduled_pay_on), sendNotBeforeAt: isoReq(r.send_not_before_at), status: r.status, inputsSha256: r.inputs_sha256, readyBy: r.ready_by, approvedBy: r.approved_by, wasLate: r.was_late, checks: r.checks, funding: r.funding, slaClockId: r.sla_clock_id };
}

const RUN_COLS = 'id, kind, cycle_id, ad_hoc_purpose, scheduled_pay_on, send_not_before_at, status, inputs_sha256, ready_by, approved_by, was_late, checks, funding, sla_clock_id';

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
