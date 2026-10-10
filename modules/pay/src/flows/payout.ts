/**
 * Idempotent payout execution flow (17 §4.5): move the attempt to `submitting` (ExecutePayoutAttempt, committed
 * first), call the rail with the attempt's idempotency key, then apply the provider's answer (ApplyPayoutResult). An
 * unknown outcome (the rail was unreachable) is left for pay.resolve_unknown_payouts to look up. The PayRunWorkflow
 * drives this per attempt with step retries; the key makes a replay safe.
 */
import { fail } from '@pantheons/kernel';
import type { ActorContext, Result } from '@pantheons/kernel';
import { ApplyPayoutResult } from '../commands/apply-payout-result';
import { ExecutePayoutAttempt } from '../commands/execute-payout-attempt';
import { RailUnavailableError } from '../domain/ports';
import type { PayRuntime } from './runtime';

export async function executePayoutFlow(rt: PayRuntime, actor: ActorContext, input: { payoutAttemptId: string; providerPayeeRef: string; group: string; destinationCurrency: string }): Promise<Result<{ status: string }>> {
  const exec = await rt.command(ExecutePayoutAttempt, actor, { payoutAttemptId: input.payoutAttemptId });
  if (!exec.ok) return exec;
  const account = await rt.providerAccount(exec.value.providerAccountId);
  if (!account) return fail({ code: 'PAY.DEPENDENCY', category: 'dependency' });
  const adapter = rt.rails.forAccount(account);
  try {
    const sent = await adapter.send({ attemptId: input.payoutAttemptId, idempotencyKey: exec.value.idempotencyKey, providerPayeeRef: input.providerPayeeRef, amountMinor: BigInt(exec.value.amountMinor), currency: exec.value.currency, ourReference: exec.value.ourReference, group: input.group, destinationCurrency: input.destinationCurrency });
    const applied = await rt.command(ApplyPayoutResult, actor, { payoutAttemptId: input.payoutAttemptId, to: sent.status, source: 'command', providerEventRef: `send:${input.payoutAttemptId}`, providerTransferRef: sent.providerTransferRef, providerPayoutRef: sent.providerPayoutRef ?? null, failureCode: sent.failureCode ?? null, providerFailureCode: sent.providerFailureCode ?? null, destinationAmountMinor: sent.destinationAmountMinor?.toString() ?? null, destinationCurrency: sent.destinationCurrency ?? null, providerFxRate: sent.providerFxRate ?? null, feeMinor: sent.feeMinor?.toString() ?? null, feeCurrency: sent.feeCurrency ?? null, occurredAt: sent.occurredAt ?? new Date().toISOString() });
    return applied.ok ? { ok: true, value: { status: sent.status } } : applied;
  } catch (e) {
    if (e instanceof RailUnavailableError) return { ok: true, value: { status: 'unknown' } }; // resolve_unknown_payouts looks it up
    throw e;
  }
}
