/**
 * Stripe Global Payouts adapter (ADR-0004 §8; 17 §4.5 item 4): v2 money-management outbound payments from our Stripe
 * financial account to a stored recipient. `POST /v2/money_management/outbound_payments` with `Stripe-Version`
 * preview; statuses processing → posted (paid) / failed / returned / canceled. Webhook verification reuses the
 * Stripe signature scheme. Built against docs.stripe.com; used only when configured (no credentials yet, 02 §3).
 */
import type { FailureCode } from '../../domain/types';
import { RailUnavailableError, WebhookSignatureError, type NormalisedProviderEvent, type NormalisedReportLine, type OnboardInput, type PayeeStatus, type PayoutRail, type ProviderBalance, type SendInput, type SendResult } from '../../domain/ports';

const API = 'https://api.stripe.com';
const PREVIEW = '2026-04-22.preview';

async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sendStatus(s: string): SendResult['status'] {
  return s === 'posted' ? 'paid' : s === 'failed' ? 'failed' : 'in_transit';
}

function statusOf(s: string): 'submitted' | 'in_transit' | 'paid' | 'failed' | 'returned' {
  return s === 'posted' ? 'paid' : s === 'failed' ? 'failed' : s === 'returned' || s === 'canceled' ? 'returned' : 'in_transit';
}

export class StripeGlobalPayoutsRail implements PayoutRail {
  readonly rail = 'stripe_global_payouts' as const;
  constructor(private readonly cfg: { apiKey: string; webhookSecret: string; financialAccount: string; apiVersion?: string }) {}

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const init: RequestInit = { method, headers: { authorization: `Bearer ${this.cfg.apiKey}`, 'content-type': 'application/json', 'Stripe-Version': this.cfg.apiVersion ?? PREVIEW, ...headers } };
    if (body) init.body = JSON.stringify(body);
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, init);
    } catch (e) {
      throw new RailUnavailableError(`stripe gp unreachable: ${(e as Error).message}`);
    }
    if (res.status === 429 || res.status >= 500) throw new RailUnavailableError(`stripe gp ${res.status}`, Number(res.headers.get('retry-after')) || null);
    const json = (await res.json()) as T & { error?: { code?: string; message?: string } };
    if (!res.ok) throw Object.assign(new Error((json as { error?: { message?: string } }).error?.message ?? `stripe gp ${res.status}`), { stripeCode: (json as { error?: { code?: string } }).error?.code });
    return json;
  }

  async onboard(input: OnboardInput): Promise<{ providerPayeeRef: string; hostedUrl: string; displayHint: string | null }> {
    // Global Payouts recipients are created server-side via the hosted recipient flow; return a placeholder link.
    const r = await this.call<{ id: string }>('POST', '/v2/money_management/recipients', { metadata: { payee_id: input.payeeId }, country: input.country }, { 'Idempotency-Key': input.idempotencyKey });
    return { providerPayeeRef: r.id, hostedUrl: `${input.returnUrl}?recipient=${r.id}`, displayHint: null };
  }

  async continueOnboarding(providerPayeeRef: string, urls: { returnUrl: string; refreshUrl: string }): Promise<{ hostedUrl: string }> {
    return { hostedUrl: `${urls.returnUrl}?recipient=${providerPayeeRef}` };
  }

  async payeeStatus(providerPayeeRef: string): Promise<{ status: PayeeStatus; requirements: string[]; displayHint: string | null }> {
    const r = await this.call<{ status?: string }>('GET', `/v2/money_management/recipients/${providerPayeeRef}`);
    return { status: (r.status === 'active' ? 'ready' : 'verifying') as PayeeStatus, requirements: [], displayHint: null };
  }

  async send(input: SendInput): Promise<SendResult> {
    const op = await this.call<{ id: string; status: string }>('POST', '/v2/money_management/outbound_payments', { from: { financial_account: this.cfg.financialAccount, currency: input.currency.toLowerCase() }, to: { recipient: input.providerPayeeRef, currency: input.destinationCurrency.toLowerCase() }, amount: { value: Number(input.amountMinor), currency: input.currency.toLowerCase() }, metadata: { payout_attempt_id: input.ourReference, transfer_group: input.group } }, { 'Idempotency-Key': input.idempotencyKey });
    return { status: sendStatus(op.status), providerObjectType: 'stripe_outbound_payment', providerTransferRef: op.id, providerPayoutRef: op.id, destinationCurrency: input.destinationCurrency, occurredAt: new Date().toISOString() };
  }

  async lookupByReference(input: { idempotencyKey: string; ourReference: string; group: string; providerTransferRef: string | null }): Promise<SendResult | 'not_found'> {
    if (input.providerTransferRef) return this.getStatus(input.providerTransferRef);
    const list = await this.call<{ data: { id: string; status: string; metadata?: Record<string, string> }[] }>('GET', `/v2/money_management/outbound_payments?limit=100`);
    const hit = list.data.find((o) => o.metadata?.['payout_attempt_id'] === input.ourReference);
    return hit ? { status: sendStatus(hit.status), providerObjectType: 'stripe_outbound_payment', providerTransferRef: hit.id, destinationCurrency: 'GBP', occurredAt: new Date().toISOString() } : 'not_found';
  }

  async getStatus(ref: string): Promise<SendResult> {
    const o = await this.call<{ id: string; status: string }>('GET', `/v2/money_management/outbound_payments/${ref}`);
    return { status: sendStatus(o.status), providerObjectType: 'stripe_outbound_payment', providerTransferRef: o.id, destinationCurrency: 'GBP', occurredAt: new Date().toISOString() };
  }

  async *listReportLines(): AsyncIterable<NormalisedReportLine> {
    // v2 money-management transactions endpoint; omitted until the preview is wired (reported).
  }

  async getBalances(): Promise<ProviderBalance[]> {
    const b = await this.call<{ balances?: { available?: { value: number; currency: string }[] } }>('GET', `/v2/money_management/financial_accounts/${this.cfg.financialAccount}`);
    return (b.balances?.available ?? []).map((a) => ({ currency: a.currency.toUpperCase(), availableMinor: BigInt(a.value), pendingMinor: 0n, asOf: new Date().toISOString() }));
  }

  async parseWebhook(rawBody: string, headers: Readonly<Record<string, string>>): Promise<NormalisedProviderEvent> {
    const header = headers['stripe-signature'] ?? '';
    const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=') as [string, string]));
    if (!parts['t'] || !parts['v1']) throw new WebhookSignatureError('missing Stripe-Signature');
    if (Math.abs(Date.now() / 1000 - Number(parts['t'])) > 300) throw new WebhookSignatureError('timestamp outside tolerance');
    if ((await hmacSha256Hex(this.cfg.webhookSecret, `${parts['t']}.${rawBody}`)) !== parts['v1']) throw new WebhookSignatureError('signature mismatch');
    const evt = JSON.parse(rawBody) as { id: string; type: string; created?: number; data: { object: Record<string, unknown> } };
    const obj = evt.data.object;
    const occurredAt = evt.created ? new Date(evt.created * 1000).toISOString() : new Date().toISOString();
    if (evt.type.includes('outbound_payment')) {
      const status = statusOf(String(obj['status'] ?? ''));
      const base: NormalisedProviderEvent = { providerEventId: evt.id, kind: 'payout', occurredAt, providerTransferRef: String(obj['id']), ourReference: (obj['metadata'] as Record<string, string> | undefined)?.['payout_attempt_id'] ?? null, status };
      return status === 'failed' ? { ...base, failureCode: 'other' as FailureCode } : base;
    }
    return { providerEventId: evt.id, kind: 'ignored', occurredAt };
  }
}
