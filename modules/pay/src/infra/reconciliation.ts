/** SQL for reconciliation runs, provider report lines, matches, balance snapshots and exceptions (17 §2.2.8). */
import { q, type Tx } from './db';

export async function openReconRun(w: Tx, r: { id: string; kind: string; providerAccountId: string | null; windowStartAt: string; windowEndAt: string; startedAt: string; jobRunId?: string | null }): Promise<void> {
  await q(w)`insert into pay.reconciliation_runs (id, kind, provider_account_id, window_start_at, window_end_at, started_at, job_run_id)
    values (${r.id}, ${r.kind}, ${r.providerAccountId}, ${r.windowStartAt}, ${r.windowEndAt}, ${r.startedAt}, ${r.jobRunId ?? null})`;
}

export async function finishReconRun(w: Tx, id: string, status: string, matched: number, exceptions: number, finishedAt: string): Promise<void> {
  await q(w)`update pay.reconciliation_runs set status = ${status}, matched_count = ${matched}, exception_count = ${exceptions}, finished_at = ${finishedAt} where id = ${id}`;
}

export async function insertReportLine(w: Tx, l: { providerAccountId: string; reportSource: string; externalId: string; entryType: string; direction: 'debit' | 'credit'; amountMinor: bigint; feeMinor: bigint; currency: string; providerObjectRef: string | null; ourReference: string | null; occurredAt: string; availableOn: string | null; rawSha256: string; ingestedByRunId: string }): Promise<string | null> {
  const rows = await q(w)<{ id: string }[]>`
    insert into pay.provider_report_lines (provider_account_id, report_source, external_id, entry_type, direction, amount_minor, fee_minor, net_minor, currency, provider_object_ref, our_reference, occurred_at, available_on, raw_sha256, ingested_by_run_id)
    values (${l.providerAccountId}, ${l.reportSource}, ${l.externalId}, ${l.entryType}, ${l.direction}, ${l.amountMinor.toString()}, ${l.feeMinor.toString()}, ${(l.amountMinor - l.feeMinor).toString()}, ${l.currency}, ${l.providerObjectRef}, ${l.ourReference}, ${l.occurredAt}, ${l.availableOn}, ${l.rawSha256}, ${l.ingestedByRunId})
    on conflict (provider_account_id, external_id) do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function reportLinesForRun(tx: Tx, providerAccountId: string, windowStartAt: string, windowEndAt: string): Promise<{ id: string; externalId: string; entryType: string; direction: 'debit' | 'credit'; amountMinor: bigint; feeMinor: bigint; currency: string; providerObjectRef: string | null; ourReference: string | null; occurredAt: string }[]> {
  const rows = await q(tx)<{ id: string; external_id: string; entry_type: string; direction: 'debit' | 'credit'; amount_minor: string; fee_minor: string; currency: string; provider_object_ref: string | null; our_reference: string | null; occurred_at: Date }[]>`
    select id, external_id, entry_type, direction, amount_minor::text, fee_minor::text, currency, provider_object_ref, our_reference, occurred_at
      from pay.provider_report_lines where provider_account_id = ${providerAccountId} and occurred_at >= ${windowStartAt} and occurred_at < ${windowEndAt} order by occurred_at`;
  return rows.map((r) => ({ id: r.id, externalId: r.external_id, entryType: r.entry_type, direction: r.direction, amountMinor: BigInt(r.amount_minor), feeMinor: BigInt(r.fee_minor), currency: r.currency.trim(), providerObjectRef: r.provider_object_ref, ourReference: r.our_reference, occurredAt: r.occurred_at.toISOString() }));
}

export async function insertMatch(w: Tx, m: { reconciliationRunId: string; providerReportLineId: string; payoutAttemptId: string | null; journalEntryId: string | null; matchMethod: string; confirmedBy?: string | null }): Promise<void> {
  await q(w)`insert into pay.reconciliation_matches (reconciliation_run_id, provider_report_line_id, payout_attempt_id, journal_entry_id, match_method, confirmed_by)
    values (${m.reconciliationRunId}, ${m.providerReportLineId}, ${m.payoutAttemptId ?? null}, ${m.journalEntryId ?? null}, ${m.matchMethod}, ${m.confirmedBy ?? null})
    on conflict (reconciliation_run_id, provider_report_line_id) do nothing`;
}

export async function upsertReconException(w: Tx, e: { reconciliationRunId: string; exceptionType: string; severity: 'blocking' | 'warning'; dedupeKey: string; providerAccountId: string | null; payoutAttemptId: string | null; providerReportLineId: string | null; practitionerId: string | null; expectedMinor: bigint | null; actualMinor: bigint | null; currency: string | null; at: string }): Promise<{ id: string; isNew: boolean }> {
  const rows = await q(w)<{ id: string }[]>`
    insert into pay.reconciliation_exceptions (reconciliation_run_id, exception_type, severity, dedupe_key, provider_account_id, payout_attempt_id, provider_report_line_id, practitioner_id, expected_minor, actual_minor, currency, first_seen_at, last_seen_at)
    values (${e.reconciliationRunId}, ${e.exceptionType}, ${e.severity}, ${e.dedupeKey}, ${e.providerAccountId}, ${e.payoutAttemptId}, ${e.providerReportLineId}, ${e.practitionerId}, ${e.expectedMinor === null ? null : e.expectedMinor.toString()}, ${e.actualMinor === null ? null : e.actualMinor.toString()}, ${e.currency}, ${e.at}, ${e.at})
    on conflict (dedupe_key) do update set last_seen_at = ${e.at}, reconciliation_run_id = ${e.reconciliationRunId}
    returning id, (xmax = 0) as is_new`;
  const r = rows[0] as { id: string; is_new?: boolean };
  return { id: r.id, isNew: (r as { is_new?: boolean }).is_new ?? false };
}

export async function insertBalanceSnapshot(w: Tx, s: { providerAccountId: string; asOfAt: string; availableMinor: bigint; pendingMinor: bigint; ledgerBalanceMinor: bigint; reconciliationRunId: string }): Promise<void> {
  await q(w)`insert into pay.provider_balance_snapshots (provider_account_id, as_of_at, available_minor, pending_minor, ledger_balance_minor, difference_minor, reconciliation_run_id)
    values (${s.providerAccountId}, ${s.asOfAt}, ${s.availableMinor.toString()}, ${s.pendingMinor.toString()}, ${s.ledgerBalanceMinor.toString()}, ${(s.availableMinor + s.pendingMinor - s.ledgerBalanceMinor).toString()}, ${s.reconciliationRunId})
    on conflict (provider_account_id, as_of_at) do nothing`;
}

export async function getReconException(tx: Tx, id: string): Promise<{ id: string; status: string; severity: string; exceptionType: string } | null> {
  const rows = await q(tx)<{ id: string; status: string; severity: string; exception_type: string }[]>`select id, status, severity, exception_type from pay.reconciliation_exceptions where id = ${id}`;
  return rows[0] ? { id: rows[0].id, status: rows[0].status, severity: rows[0].severity, exceptionType: rows[0].exception_type } : null;
}
