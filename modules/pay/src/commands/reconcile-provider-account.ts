/**
 * pay.ReconcileProviderAccount (17 §4.12): matches the provider report lines in a window to payout attempts, posts
 * fee and top-up journal entries, snapshots the balance, and opens or re-stamps exceptions by dedupe key.
 * `pay.reconciliation.exception_raised` for a new blocking one.
 */
import { PayReconciliationExceptionRaised } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { balanceMismatch, dedupeKey, matchReportLine, severityOf, type AttemptView, type ReportLine } from '../domain/reconciliation';
import { feePosting, fundingLandedPosting } from '../domain/posting-rules';
import type { ReconExceptionType } from '../domain/types';
import { newId, q } from '../infra/db';
import { ensureOpenPeriod, postEntry, accountBalance } from '../infra/journal';
import { attemptsWhere } from '../infra/runs';
import { finishReconRun, insertBalanceSnapshot, insertMatch, openReconRun, reportLinesForRun, upsertReconException } from '../infra/reconciliation';
import { INGEST_PROVIDER_REPORTS_JOB } from './ingest-provider-report';
import { guarded, numberParam, payFail } from './_shared';

const uuid = z.uuid();

export const ReconcileProviderAccount = defineCommand({
  name: 'pay.ReconcileProviderAccount',
  input: z.object({ providerAccountId: uuid, windowStartAt: z.string(), windowEndAt: z.string(), balance: z.object({ availableMinor: z.string().regex(/^-?\d+$/), pendingMinor: z.string().regex(/^-?\d+$/) }).nullable().default(null) }),
  output: z.object({ reconciliationRunId: uuid, matched: z.number().int(), exceptions: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, INGEST_PROVIDER_REPORTS_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ reconciliationRunId: string; matched: number; exceptions: number }>(async () => {
      const tolerance = await numberParam(ctx, 'pay.recon_tolerance_minor');
      if (!tolerance.ok) return tolerance;
      const accRows = await q(ctx.tx)<{ currency: string }[]>`select currency from pay.provider_accounts where id = ${input.providerAccountId}`;
      if (!accRows[0]) return payFail('notFound', { reason: 'provider_account' });
      const currency = accRows[0].currency.trim();
      const reportLines = await reportLinesForRun(ctx.tx, input.providerAccountId, input.windowStartAt, input.windowEndAt);
      const attemptRows = await attemptsWhere(ctx.tx, 'provider_account_id = $1', [input.providerAccountId]);
      const attempts: AttemptView[] = attemptRows.map((a) => ({ id: a.id, typedId: a.ourReference, providerTransferRef: a.providerTransferRef, providerPayoutRef: a.providerPayoutRef, amountMinor: a.amountMinor, currency: a.currency, status: a.status, inTransitAt: a.inTransitAt, payRunItemId: a.payRunItemId }));
      return ctx.asWriter('pay', async (w) => {
        const runId = newId(ctx.now);
        await openReconRun(w, { id: runId, kind: 'provider_transactions', providerAccountId: input.providerAccountId, windowStartAt: input.windowStartAt, windowEndAt: input.windowEndAt, startedAt: ctx.now });
        await ensureOpenPeriod(w, ctx.now.slice(0, 7));
        let matched = 0;
        let exceptions = 0;
        const raiseException = async (type: ReconExceptionType, object: string, line: ReportLine | null, attemptId: string | null) => {
          const r = await upsertReconException(w, { reconciliationRunId: runId, exceptionType: type, severity: severityOf(type), dedupeKey: dedupeKey(type, object), providerAccountId: input.providerAccountId, payoutAttemptId: attemptId, providerReportLineId: line?.id ?? null, practitionerId: null, expectedMinor: null, actualMinor: null, currency, at: ctx.now });
          exceptions++;
          if (r.isNew && severityOf(type) === 'blocking') {
            const e = await ctx.emit(PayReconciliationExceptionRaised, { exception_id: formatTypedId('rex', r.id), type, severity: 'blocking', provider_account_id: formatTypedId('pye', input.providerAccountId) }, { aggregateId: r.id });
            if (!e.ok) throw new Error(e.error.code);
          }
        };
        for (const rl of reportLines) {
          const line: ReportLine = { id: rl.id, externalId: rl.externalId, entryType: rl.entryType as ReportLine['entryType'], direction: rl.direction, amountMinor: rl.amountMinor, feeMinor: rl.feeMinor, currency: rl.currency, providerObjectRef: rl.providerObjectRef, ourReference: rl.ourReference, occurredAt: rl.occurredAt };
          const outcome = matchReportLine(line, attempts);
          if (outcome.kind === 'fee') {
            const je = await postEntry(w, feePosting(input.providerAccountId), rl.amountMinor, currency, { sourceType: 'provider_report_line', sourceId: rl.id, idempotencyKey: `fee:${rl.id}` });
            await insertMatch(w, { reconciliationRunId: runId, providerReportLineId: rl.id, payoutAttemptId: null, journalEntryId: je, matchMethod: 'provider_ref' });
            matched++;
          } else if (outcome.kind === 'topup') {
            const je = await postEntry(w, fundingLandedPosting(input.providerAccountId), rl.amountMinor, currency, { sourceType: 'provider_report_line', sourceId: rl.id, idempotencyKey: `topup:${rl.id}` });
            await insertMatch(w, { reconciliationRunId: runId, providerReportLineId: rl.id, payoutAttemptId: null, journalEntryId: je, matchMethod: 'provider_ref' });
            matched++;
          } else if (outcome.kind === 'match') {
            await insertMatch(w, { reconciliationRunId: runId, providerReportLineId: rl.id, payoutAttemptId: outcome.attemptId, journalEntryId: null, matchMethod: outcome.method });
            matched++;
            if (outcome.mismatch) await raiseException(outcome.mismatch, rl.id, line, outcome.attemptId);
          } else if (outcome.kind === 'fuzzy') {
            await raiseException('unmatched_provider_line', rl.id, line, outcome.attemptId);
          } else {
            await raiseException('unmatched_provider_line', rl.id, line, null);
          }
        }
        if (input.balance) {
          const ledger = await accountBalance(w, '1020', currency, { providerAccountId: input.providerAccountId });
          const available = BigInt(input.balance.availableMinor);
          const pending = BigInt(input.balance.pendingMinor);
          await insertBalanceSnapshot(w, { providerAccountId: input.providerAccountId, asOfAt: input.windowEndAt, availableMinor: available, pendingMinor: pending, ledgerBalanceMinor: ledger, reconciliationRunId: runId });
          if (balanceMismatch(available, pending, ledger, BigInt(tolerance.value))) await raiseException('balance_mismatch', `${input.providerAccountId}:${input.windowEndAt}`, null, null);
        }
        await finishReconRun(w, runId, exceptions > 0 ? 'completed_with_exceptions' : 'completed', matched, exceptions, ctx.now);
        return ok({ reconciliationRunId: runId, matched, exceptions });
      });
    }),
});
