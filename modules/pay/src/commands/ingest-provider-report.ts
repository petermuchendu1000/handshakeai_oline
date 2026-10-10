/**
 * pay.IngestProviderReport (17 §4.12; job `pay.ingest_provider_reports`): opens a `provider_transactions`
 * reconciliation run and stores the provider rows the adapter fetched, deduped by `(provider_account, external_id)`.
 * The raw rows are archived in storage by the flow; here only the parsed, hashed facts are stored.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { newId } from '../infra/db';
import { finishReconRun, insertReportLine, openReconRun } from '../infra/reconciliation';
import { guarded } from './_shared';

const uuid = z.uuid();
export const INGEST_PROVIDER_REPORTS_JOB = 'pay.ingest_provider_reports';

const reportLine = z.object({
  reportSource: z.enum(['stripe_balance_transactions', 'stripe_connected_payouts', 'stripe_outbound_payments', 'wise_balance_statement']),
  externalId: z.string().min(1).max(200),
  entryType: z.enum(['transfer', 'transfer_reversal', 'payout', 'payout_failure', 'outbound_payment', 'outbound_return', 'fee', 'topup', 'fx_conversion', 'adjustment', 'other']),
  direction: z.enum(['debit', 'credit']),
  amountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/),
  feeMinor: z.string().regex(/^(0|[1-9][0-9]*)$/).default('0'),
  currency: z.string().regex(/^[A-Z]{3}$/),
  providerObjectRef: z.string().max(200).nullable().default(null),
  ourReference: z.string().max(100).nullable().default(null),
  occurredAt: z.string(),
  availableOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  rawSha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export const IngestProviderReport = defineCommand({
  name: 'pay.IngestProviderReport',
  input: z.object({ providerAccountId: uuid, windowStartAt: z.string(), windowEndAt: z.string(), lines: z.array(reportLine).max(5000) }),
  output: z.object({ reconciliationRunId: uuid, ingested: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, INGEST_PROVIDER_REPORTS_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ reconciliationRunId: string; ingested: number }>(async () =>
      ctx.asWriter('pay', async (w) => {
        const runId = newId(ctx.now);
        await openReconRun(w, { id: runId, kind: 'provider_transactions', providerAccountId: input.providerAccountId, windowStartAt: input.windowStartAt, windowEndAt: input.windowEndAt, startedAt: ctx.now });
        let ingested = 0;
        for (const l of input.lines) {
          const id = await insertReportLine(w, { providerAccountId: input.providerAccountId, reportSource: l.reportSource, externalId: l.externalId, entryType: l.entryType, direction: l.direction, amountMinor: BigInt(l.amountMinor), feeMinor: BigInt(l.feeMinor), currency: l.currency, providerObjectRef: l.providerObjectRef, ourReference: l.ourReference, occurredAt: l.occurredAt, availableOn: l.availableOn, rawSha256: l.rawSha256, ingestedByRunId: runId });
          if (id) ingested++;
        }
        await finishReconRun(w, runId, 'completed', 0, 0, ctx.now);
        return ok({ reconciliationRunId: runId, ingested });
      }),
    ),
});
