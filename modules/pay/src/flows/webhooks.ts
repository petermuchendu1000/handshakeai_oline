/**
 * Provider webhook handlers (17 §4.5 item 5): the route hands the raw body and headers here; the adapter verifies the
 * signature before parsing (throws WebhookSignatureError), and the normalised event is mapped to a command through
 * the ACL — ApplyPayoutResult (deduped by provider event id), ApplyPayeeStatus, or RecordTaxDocument. The raw payload
 * is stored in 26's webhook inbox by the route; this maps it. No credentials exist yet, so these run only once a
 * provider account is configured (02 §3).
 */
import { fail } from '@pantheons/kernel';
import type { ActorContext, Result } from '@pantheons/kernel';
import { ApplyPayeeStatus } from '../commands/apply-payee-status';
import { ApplyPayoutResult } from '../commands/apply-payout-result';
import { WebhookSignatureError } from '../domain/ports';
import type { PayRuntime } from './runtime';

export interface WebhookOutcome {
  readonly handled: boolean;
  readonly kind: string;
  readonly signatureValid: boolean;
}

async function handle(rt: PayRuntime, actor: ActorContext, providerAccountId: string, rawBody: string, headers: Record<string, string>): Promise<Result<WebhookOutcome>> {
  const account = await rt.providerAccount(providerAccountId);
  if (!account) return fail({ code: 'PAY.NOT_FOUND', category: 'not_found' });
  const adapter = rt.rails.forAccount(account);
  let event;
  try {
    event = await adapter.parseWebhook(rawBody, headers);
  } catch (e) {
    if (e instanceof WebhookSignatureError) return { ok: true, value: { handled: false, kind: 'signature_invalid', signatureValid: false } };
    throw e;
  }
  if (event.kind === 'payout' && event.status) {
    const r = await rt.command(ApplyPayoutResult, actor, { providerAccountId, providerTransferRef: event.providerTransferRef ?? null, to: event.status, source: 'webhook', providerEventRef: event.providerEventId, failureCode: event.failureCode ?? null, providerFailureCode: event.providerFailureCode ?? null, feeMinor: event.feeMinor?.toString() ?? null, occurredAt: event.occurredAt });
    return r.ok ? { ok: true, value: { handled: true, kind: 'payout', signatureValid: true } } : r;
  }
  if (event.kind === 'payee' && event.providerPayeeRef && event.payeeStatus) {
    const r = await rt.command(ApplyPayeeStatus, actor, { providerPayeeRef: event.providerPayeeRef, providerStatus: event.payeeStatus, requirements: [...(event.requirements ?? [])], providerEventRef: event.providerEventId });
    return r.ok ? { ok: true, value: { handled: true, kind: 'payee', signatureValid: true } } : r;
  }
  return { ok: true, value: { handled: false, kind: event.kind, signatureValid: true } };
}

export const handleStripeWebhook = (rt: PayRuntime, actor: ActorContext, providerAccountId: string, rawBody: string, headers: Record<string, string>): Promise<Result<WebhookOutcome>> => handle(rt, actor, providerAccountId, rawBody, headers);
export const handleWiseWebhook = (rt: PayRuntime, actor: ActorContext, providerAccountId: string, rawBody: string, headers: Record<string, string>): Promise<Result<WebhookOutcome>> => handle(rt, actor, providerAccountId, rawBody, headers);
