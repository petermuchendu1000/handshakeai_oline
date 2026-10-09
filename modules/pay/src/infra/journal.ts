/**
 * The journal's one path in (17 §2.2.7 rule 3): `pay.post_journal_entry` as writer_pay. The function validates
 * balance, periods, the 5900 rule and idempotency; this only shapes its arguments.
 */
import type { AccountRef, PostingPlan } from '../domain/posting-rules';
import { q, type Tx } from './db';

export interface PostingMeta {
  readonly sourceType: 'pay_line_event' | 'payout_attempt_event' | 'provider_report_line' | 'reconciliation_exception' | 'manual';
  readonly sourceId: string;
  readonly idempotencyKey: string;
  readonly decisionRecordId?: string | null;
  readonly effectiveAt?: string | null;
  readonly correctsPeriodKey?: string | null;
  readonly payLineId?: string | null;
  readonly payoutAttemptId?: string | null;
}

function account(a: AccountRef, currency: string): Record<string, string> {
  return {
    code: a.code,
    currency,
    ...(a.practitionerId ? { practitionerId: a.practitionerId } : {}),
    ...(a.providerAccountId ? { providerAccountId: a.providerAccountId } : {}),
    ...(a.contractingEntityId ? { contractingEntityId: a.contractingEntityId } : {}),
  };
}

export async function postEntry(w: Tx, plan: PostingPlan, amountMinor: bigint, currency: string, meta: PostingMeta): Promise<string> {
  if (amountMinor <= 0n) throw new Error('journal postings are positive');
  const entry = {
    entryType: plan.entryType,
    effectiveAt: meta.effectiveAt ?? '',
    correctsPeriodKey: meta.correctsPeriodKey ?? '',
    sourceType: meta.sourceType,
    sourceId: meta.sourceId,
    decisionRecordId: meta.decisionRecordId ?? '',
    idempotencyKey: meta.idempotencyKey,
    descriptionCode: plan.descriptionCode,
  };
  const leg = (a: AccountRef, direction: 'debit' | 'credit') => ({
    account: account(a, currency),
    direction,
    amountMinor: amountMinor.toString(),
    currency,
    ...(meta.payLineId ? { payLineId: meta.payLineId } : {}),
    ...(meta.payoutAttemptId ? { payoutAttemptId: meta.payoutAttemptId } : {}),
  });
  const sql = q(w);
  const rows = await sql<{ id: string }[]>`select pay.post_journal_entry(${sql.json(entry as never)}, ${sql.json([leg(plan.debit, 'debit'), leg(plan.credit, 'credit')] as never)}) as id`;
  return (rows[0] as { id: string }).id;
}

/** ReverseJournalEntry (17 §2.2.7 rule 5): the mirror image, at most once. */
export async function reverseEntry(w: Tx, entryId: string, idempotencyKey: string, decisionRecordId: string): Promise<string> {
  const rows = await q(w)<{ id: string }[]>`select pay.reverse_journal_entry(${entryId}, ${idempotencyKey}, ${decisionRecordId}) as id`;
  return (rows[0] as { id: string }).id;
}

export async function ensureOpenPeriod(w: Tx, periodKey: string): Promise<void> {
  await q(w)`insert into pay.accounting_periods (period_key) values (${periodKey}) on conflict (period_key) do nothing`;
}

export async function entryInfo(tx: Tx, entryId: string): Promise<{ id: string; sourceType: string; reversed: boolean; reversesEntryId: string | null; periodKey: string } | null> {
  const rows = await q(tx)<{ id: string; source_type: string; reverses_entry_id: string | null; period_key: string; reversed: boolean }[]>`
    select e.id, e.source_type, e.reverses_entry_id, e.period_key,
           exists (select 1 from pay.journal_entries r where r.reverses_entry_id = e.id) as reversed
      from pay.journal_entries e where e.id = ${entryId}`;
  const r = rows[0];
  return r ? { id: r.id, sourceType: r.source_type, reversed: r.reversed, reversesEntryId: r.reverses_entry_id, periodKey: r.period_key } : null;
}

/** Balance of one account (code, currency, sub-ledger), 0 when never opened. */
export async function accountBalance(tx: Tx, code: string, currency: string, sub: { practitionerId?: string; providerAccountId?: string }): Promise<bigint> {
  const rows = await q(tx)<{ b: string | null }[]>`
    select sum(b.balance_minor)::text as b from pay.gl_accounts a join pay.gl_account_balances b on b.gl_account_id = a.id
     where a.code = ${code} and a.currency = ${currency}
       and a.practitioner_id is not distinct from ${sub.practitionerId ?? null}::uuid
       and a.provider_account_id is not distinct from ${sub.providerAccountId ?? null}::uuid`;
  return BigInt(rows[0]?.b ?? '0');
}
