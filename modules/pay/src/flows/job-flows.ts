/**
 * The bodies of pay's provider-calling jobs (17 §4.5, §4.12, §7; 00 §10, 26 §4.6). Each flow runs **outside** any
 * transaction: it reads its work list through one short command, makes the provider calls, and applies each answer
 * through another short command. A Stripe, Wise or ECB round trip — with its retries and timeouts — must never sit
 * inside an open Postgres transaction, least of all on the money path.
 *
 * These are the flows the jobs route runs for the job names in `providerJobs`; the single-command path is for the
 * DB-only jobs. Every flow is safe to re-run: the attempt idempotency key makes a replay a no-op at the provider,
 * and each applying command is idempotent on its provider event reference.
 */
import { systemActor, type ActorContext } from '@pantheons/kernel';
import { ApplyPayeeStatus } from '../commands/apply-payee-status';
import { ApplyPayoutResult } from '../commands/apply-payout-result';
import { IngestProviderReport } from '../commands/ingest-provider-report';
import { ListDuePayoutAttempts, ListFxPairsToSnapshot, ListPayeesToSync, ListPayoutsToPoll, ListProviderAccountsToReconcile, ListUnknownPayouts, type AttemptWork } from '../commands/provider-worklists';
import { ReconcileProviderAccount } from '../commands/reconcile-provider-account';
import { ResolveUnknownPayout } from '../commands/resolve-unknown-payout';
import { SnapshotFxRates } from '../commands/snapshot-fx-rates';
import { RailUnavailableError, type NormalisedReportLine, type PayoutRail } from '../domain/ports';
import { executePayoutFlow } from './payout';
import type { PayRuntime } from './runtime';

export const EXECUTE_DUE_ATTEMPTS_JOB = 'pay.execute_due_attempts';
export const POLL_PAYOUTS_JOB = 'pay.poll_payouts';
export const RESOLVE_UNKNOWN_JOB = 'pay.resolve_unknown_payouts';
export const SYNC_PAYEE_STATUS_JOB = 'pay.sync_payee_status';
export const RECONCILE_PROVIDER_JOB = 'pay.reconcile_provider_accounts';
export const SNAPSHOT_FX_JOB = 'pay.snapshot_fx_rates';

export interface JobRunSummary {
  readonly attempted: number;
  readonly applied: number;
  readonly unreachable: number;
  readonly skipped: number;
}

const summary = (s: Partial<JobRunSummary>): JobRunSummary => ({ attempted: 0, applied: 0, unreachable: 0, skipped: 0, ...s });

const actorFor = (job: `pay.${string}`, correlationId: string): ActorContext => systemActor(job, correlationId);

/** The rail for an attempt's provider account, or null when the account has gone (reported, never guessed). */
async function railFor(rt: PayRuntime, providerAccountId: string): Promise<PayoutRail | null> {
  const account = await rt.providerAccount(providerAccountId);
  return account ? rt.rails.forAccount(account) : null;
}

/** `pay.execute_due_attempts`: sends the attempts the run created, one provider call each. */
export async function runDuePayouts(rt: PayRuntime, correlationId: string): Promise<JobRunSummary> {
  const actor = actorFor(EXECUTE_DUE_ATTEMPTS_JOB, correlationId);
  const list = await rt.command(ListDuePayoutAttempts, actor, {});
  if (!list.ok) return summary({});
  let applied = 0;
  let unreachable = 0;
  let skipped = 0;
  for (const work of list.value.attempts) {
    if (work.providerPayeeRef === null) { skipped += 1; continue; } // no payee at the provider yet: the run excluded it
    const sent = await executePayoutFlow(rt, actor, { payoutAttemptId: work.payoutAttemptId, providerPayeeRef: work.providerPayeeRef, group: work.group, destinationCurrency: work.destinationCurrency });
    if (!sent.ok) { skipped += 1; continue; }
    if (sent.value.status === 'unknown') unreachable += 1;
    else applied += 1;
  }
  return summary({ attempted: list.value.attempts.length, applied, unreachable, skipped });
}

/** `pay.poll_payouts`: asks the rail where each in-flight attempt stands (the webhook is the fast path). */
export async function pollPayouts(rt: PayRuntime, correlationId: string): Promise<JobRunSummary> {
  const actor = actorFor(POLL_PAYOUTS_JOB, correlationId);
  const list = await rt.command(ListPayoutsToPoll, actor, {});
  if (!list.ok) return summary({});
  let applied = 0;
  let unreachable = 0;
  let skipped = 0;
  for (const work of list.value.attempts) {
    const rail = await railFor(rt, work.providerAccountId);
    if (rail === null || work.providerTransferRef === null) { skipped += 1; continue; }
    try {
      const status = await rail.getStatus(work.providerTransferRef);
      const r = await rt.command(ApplyPayoutResult, actor, {
        payoutAttemptId: work.payoutAttemptId, to: status.status, source: 'poll', providerEventRef: `poll:${work.payoutAttemptId}:${status.status}`,
        providerTransferRef: status.providerTransferRef, providerPayoutRef: status.providerPayoutRef ?? null,
        failureCode: status.failureCode ?? null, providerFailureCode: status.providerFailureCode ?? null,
        destinationAmountMinor: status.destinationAmountMinor?.toString() ?? null, destinationCurrency: status.destinationCurrency ?? null,
        providerFxRate: status.providerFxRate ?? null, feeMinor: status.feeMinor?.toString() ?? null, feeCurrency: status.feeCurrency ?? null,
        occurredAt: status.occurredAt ?? new Date().toISOString(),
      });
      if (r.ok) applied += 1;
      else skipped += 1;
    } catch (error) {
      if (error instanceof RailUnavailableError) { unreachable += 1; continue; }
      throw error;
    }
  }
  return summary({ attempted: list.value.attempts.length, applied, unreachable, skipped });
}

/** `pay.resolve_unknown_payouts`: looks an unconfirmed attempt up by reference; never re-sends it (C5). */
export async function resolveUnknownPayouts(rt: PayRuntime, correlationId: string): Promise<JobRunSummary> {
  const actor = actorFor(RESOLVE_UNKNOWN_JOB, correlationId);
  const list = await rt.command(ListUnknownPayouts, actor, {});
  if (!list.ok) return summary({});
  let applied = 0;
  let unreachable = 0;
  let skipped = 0;
  for (const work of list.value.attempts) {
    const rail = await railFor(rt, work.providerAccountId);
    if (rail === null) { skipped += 1; continue; }
    try {
      const found = await rail.lookupByReference({ idempotencyKey: work.idempotencyKey, ourReference: work.ourReference, group: work.group, providerTransferRef: work.providerTransferRef });
      const occurredAt = (found !== 'not_found' ? found.occurredAt : null) ?? new Date().toISOString();
      const r = await rt.command(ResolveUnknownPayout, actor, {
        payoutAttemptId: work.payoutAttemptId, found: found !== 'not_found',
        ...(found !== 'not_found' ? { to: found.status, providerTransferRef: found.providerTransferRef, providerPayoutRef: found.providerPayoutRef ?? null } : {}),
        occurredAt,
      });
      if (r.ok) applied += 1;
      else skipped += 1;
    } catch (error) {
      if (error instanceof RailUnavailableError) { unreachable += 1; continue; }
      throw error;
    }
  }
  return summary({ attempted: list.value.attempts.length, applied, unreachable, skipped });
}

/** `pay.sync_payee_status`: refreshes the provider's view of each method still in setup (E-33). */
export async function syncPayeeStatus(rt: PayRuntime, correlationId: string): Promise<JobRunSummary> {
  const actor = actorFor(SYNC_PAYEE_STATUS_JOB, correlationId);
  const list = await rt.command(ListPayeesToSync, actor, {});
  if (!list.ok) return summary({});
  let applied = 0;
  let unreachable = 0;
  let skipped = 0;
  for (const work of list.value.methods) {
    const rail = await railFor(rt, work.providerAccountId);
    if (rail === null) { skipped += 1; continue; }
    try {
      const status = await rail.payeeStatus(work.providerPayeeRef);
      const r = await rt.command(ApplyPayeeStatus, actor, {
        payoutMethodId: work.payoutMethodId, providerStatus: status.status, requirements: [...status.requirements],
        providerEventRef: `sync:${work.payoutMethodId}:${status.status}`,
      });
      if (r.ok) applied += 1;
      else skipped += 1;
    } catch (error) {
      if (error instanceof RailUnavailableError) { unreachable += 1; continue; }
      throw error;
    }
  }
  return summary({ attempted: list.value.methods.length, applied, unreachable, skipped });
}

const REPORT_WINDOW_HOURS = 72;

function reportLineInput(line: NormalisedReportLine, rawSha256: string) {
  return {
    reportSource: line.reportSource, externalId: line.externalId, entryType: line.entryType, direction: line.direction,
    amountMinor: line.amountMinor.toString(), feeMinor: line.feeMinor.toString(), currency: line.currency,
    providerObjectRef: line.providerObjectRef, ourReference: line.ourReference, occurredAt: line.occurredAt,
    availableOn: line.availableOn, rawSha256,
  };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * `pay.reconcile_provider_accounts`: fetches each account's report window and balances, stores them, then runs the
 * matching command. Ingestion and matching are separate transactions so a long provider page cannot hold either.
 */
export async function reconcileProviderAccounts(rt: PayRuntime, correlationId: string): Promise<JobRunSummary> {
  const actor = actorFor(RECONCILE_PROVIDER_JOB, correlationId);
  const list = await rt.command(ListProviderAccountsToReconcile, actor, {});
  if (!list.ok) return summary({});
  const windowEndAt = new Date().toISOString();
  const windowStartAt = new Date(Date.parse(windowEndAt) - REPORT_WINDOW_HOURS * 3_600_000).toISOString();
  let applied = 0;
  let unreachable = 0;
  let skipped = 0;
  for (const account of list.value.accounts) {
    const rail = await railFor(rt, account.providerAccountId);
    if (rail === null) { skipped += 1; continue; }
    try {
      const lines = [];
      for await (const line of rail.listReportLines({ from: windowStartAt, to: windowEndAt })) {
        lines.push(reportLineInput(line, await sha256Hex(line.raw)));
        if (lines.length >= 5000) break; // the command's page limit; the next run picks the rest up
      }
      const ingested = await rt.command(IngestProviderReport, actor, { providerAccountId: account.providerAccountId, windowStartAt, windowEndAt, lines });
      if (!ingested.ok) { skipped += 1; continue; }
      const balances = await rail.getBalances();
      const balance = balances.find((b) => b.currency.trim().toUpperCase() === account.currency.toUpperCase());
      const matched = await rt.command(ReconcileProviderAccount, actor, {
        providerAccountId: account.providerAccountId, windowStartAt, windowEndAt,
        balance: balance ? { availableMinor: balance.availableMinor.toString(), pendingMinor: balance.pendingMinor.toString() } : null,
      });
      if (matched.ok) applied += 1;
      else skipped += 1;
    } catch (error) {
      if (error instanceof RailUnavailableError) { unreachable += 1; continue; }
      throw error;
    }
  }
  return summary({ attempted: list.value.accounts.length, applied, unreachable, skipped });
}

/** `pay.snapshot_fx_rates`: the day's ECB reference rates for the pairs the rails actually convert (R-153). */
export async function snapshotFxRates(rt: PayRuntime, correlationId: string): Promise<JobRunSummary> {
  const actor = actorFor(SNAPSHOT_FX_JOB, correlationId);
  const list = await rt.command(ListFxPairsToSnapshot, actor, {});
  if (!list.ok || list.value.pairs.length === 0) return summary({});
  const rates = await rt.fx.fetch(list.value.pairs);
  if (rates.length === 0) return summary({ attempted: list.value.pairs.length, unreachable: list.value.pairs.length });
  const fetchedAt = rates[0]?.fetchedAt ?? new Date().toISOString();
  const stored = await rt.command(SnapshotFxRates, actor, { fetchedAt, rates: rates.map((r) => ({ base: r.base, quote: r.quote, rate: r.rate })) });
  return summary({ attempted: list.value.pairs.length, applied: stored.ok ? stored.value.inserted : 0, skipped: stored.ok ? 0 : rates.length });
}

/**
 * What the jobs route needs: the flow behind each provider-calling job name, with the cron and scope it is declared
 * on, in the same shape 11 and 13 export (so `job-dispatch.ts` reads all three the same way). Every one of these job
 * names is also declared in `jobs.ts`, so the release's schedule set is complete from the declarations alone.
 */
export const providerJobs: Readonly<Record<string, { cron: string; environmentScope: 'all' | 'production'; run: (rt: PayRuntime, correlationId: string) => Promise<JobRunSummary> }>> = {
  [EXECUTE_DUE_ATTEMPTS_JOB]: { cron: '*/5 * * * *', environmentScope: 'all', run: runDuePayouts },
  [POLL_PAYOUTS_JOB]: { cron: '*/15 * * * *', environmentScope: 'all', run: pollPayouts },
  [RESOLVE_UNKNOWN_JOB]: { cron: '*/10 * * * *', environmentScope: 'all', run: resolveUnknownPayouts },
  [SYNC_PAYEE_STATUS_JOB]: { cron: '0 5 * * *', environmentScope: 'all', run: syncPayeeStatus },
  [RECONCILE_PROVIDER_JOB]: { cron: '20 3 * * *', environmentScope: 'all', run: reconcileProviderAccounts },
  [SNAPSHOT_FX_JOB]: { cron: '30 16 * * 1-5', environmentScope: 'all', run: snapshotFxRates },
};

/** The attempt work list shape the flows pass around (re-exported for the composition root's types). */
export type { AttemptWork };
