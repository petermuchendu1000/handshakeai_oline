/**
 * pay.ApplyPayoutResult (17 §4.5, §4.6): the ACL from a verified webhook, a poll or reconciliation applies a provider
 * status to an attempt — transitions in order, cash journal entries posted once by key, item and line moves, run
 * status, late incidents, `pay.payout.succeeded`/`failed`/`returned`. Idempotent by `providerEventRef`.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { failureClassOf } from '../domain/runs';
import { retryDelayMinutes } from '../domain/schedule';
import type { FailureCode } from '../domain/types';
import { attemptsWhere, getAttempt } from '../infra/runs';
import { guarded, numberParams, payFail } from './_shared';
import { applyResult, type ResultSpec } from './_payouts';

const uuid = z.uuid();
export const APPLY_PAYOUT_JOB = 'pay.poll_payouts';
const minor = z.string().regex(/^(0|[1-9][0-9]*)$/);

export const ApplyPayoutResult = defineCommand({
  name: 'pay.ApplyPayoutResult',
  input: z.object({
    payoutAttemptId: uuid.optional(),
    providerAccountId: uuid.optional(),
    providerTransferRef: z.string().max(200).nullable().default(null),
    providerPayoutRef: z.string().max(200).nullable().default(null),
    to: z.enum(['submitted', 'in_transit', 'paid', 'failed', 'returned']),
    source: z.enum(['command', 'webhook', 'poll', 'reconciliation']).default('webhook'),
    providerEventRef: z.string().max(200).nullable().default(null),
    failureCode: z.enum(['account_closed', 'invalid_account', 'payee_restricted', 'insufficient_platform_balance', 'provider_outage', 'rate_limited', 'compliance_review', 'currency_unsupported', 'other']).nullable().default(null),
    providerFailureCode: z.string().max(200).nullable().default(null),
    destinationAmountMinor: minor.nullable().default(null),
    destinationCurrency: z.string().regex(/^[A-Z]{3}$/).nullable().default(null),
    providerFxRate: z.string().nullable().default(null),
    feeMinor: minor.nullable().default(null),
    feeCurrency: z.string().regex(/^[A-Z]{3}$/).nullable().default(null),
    occurredAt: z.string(),
  }),
  output: z.object({ applied: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, APPLY_PAYOUT_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ applied: boolean }>(async () => {
      let attempt = input.payoutAttemptId ? await getAttempt(ctx.tx, input.payoutAttemptId) : null;
      if (!attempt && input.providerAccountId && input.providerTransferRef) {
        attempt = (await attemptsWhere(ctx.tx, 'provider_account_id = $1 and provider_transfer_ref = $2', [input.providerAccountId, input.providerTransferRef]))[0] ?? null;
      }
      if (!attempt && input.providerAccountId && input.providerPayoutRef) {
        attempt = (await attemptsWhere(ctx.tx, 'provider_account_id = $1 and provider_payout_ref = $2', [input.providerAccountId, input.providerPayoutRef]))[0] ?? null;
      }
      if (!attempt) return payFail('notFound', { reason: 'attempt' });
      const a = attempt;
      let failTerminal: boolean | undefined;
      let nextRetryAt: string | null = null;
      if (input.to === 'failed') {
        const cls = failureClassOf((input.failureCode ?? 'other') as FailureCode);
        const p = await numberParams(ctx, ['pay.payout_max_attempts', 'pay.payout_retry_base_minutes'] as const);
        if (!p.ok) return p;
        failTerminal = cls !== 'retryable' || a.attemptNo >= p.value['pay.payout_max_attempts'];
        if (!failTerminal) nextRetryAt = new Date(Date.parse(input.occurredAt) + retryDelayMinutes(a.attemptNo, p.value['pay.payout_retry_base_minutes']) * 60_000).toISOString();
      }
      const spec: ResultSpec = { to: input.to, source: input.source, providerEventRef: input.providerEventRef, providerTransferRef: input.providerTransferRef, providerPayoutRef: input.providerPayoutRef, failureCode: input.failureCode, providerFailureCode: input.providerFailureCode, destinationAmountMinor: input.destinationAmountMinor, destinationCurrency: input.destinationCurrency, providerFxRate: input.providerFxRate, feeMinor: input.feeMinor, feeCurrency: input.feeCurrency, ...(failTerminal !== undefined ? { failTerminal } : {}), nextRetryAt, occurredAt: input.occurredAt };
      return ctx.asWriter('pay', (w) => applyResult(ctx, w, a, spec));
    }),
});
