/**
 * Stripe Connect (Express) adapter (ADR-0004 §8; 17 §4.5 item 4). Platform balance → connected account:
 * `POST /v1/transfers` with `transfer_group` and `metadata.payout_attempt_id`, `Idempotency-Key: <pyt_...>`;
 * manual connected-account payouts (`POST /v1/payouts` with `Stripe-Account`, key `<pyt_...>:payout`). Webhooks are
 * verified with the `Stripe-Signature` header (t=,v1= HMAC-SHA256 of `${t}.${payload}`, tolerance 300s). No Stripe
 * credentials exist yet (02 §3): this adapter is built against docs.stripe.com and used only when `PAY_RAILS=stripe`.
 */
import type { FailureCode } from '../../domain/types';
import { RailUnavailableError, WebhookSignatureError, type NormalisedProviderEvent, type NormalisedReportLine, type OnboardInput, type PayeeStatus, type PayoutRail, type ProviderBalance, type SendInput, type SendResult } from '../../domain/ports';

const API = 'https://api.stripe.com';

function form(obj: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) p.set(k, String(v));
  return p.toString();
}

async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class StripeConnectRail implements PayoutRail {
  readonly rail = 'stripe_connect' as const;
  constructor(private readonly cfg: { apiKey: string; webhookSecret: string; connectedAccount?: string; apiVersion?: string }) {}

  private async call<T>(method: 'GET' | 'POST', path: string, body?: Record<string, string | number | undefined>, headers: Record<string, string> = {}): Promise<T> {
    const h: Record<string, string> = { authorization: `Bearer ${this.cfg.apiKey}`, 'content-type': 'application/x-www-form-urlencoded', ...headers };
    if (this.cfg.apiVersion) h['Stripe-Version'] = this.cfg.apiVersion;
    const init: RequestInit = { method, headers: h };
    if (body) init.body = form(body);
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, init);
    } catch (e) {
      throw new RailUnavailableError(`stripe unreachable: ${(e as Error).message}`);
    }
    if (res.status === 429 || res.status >= 500) throw new RailUnavailableError(`stripe ${res.status}`, Number(res.headers.get('retry-after')) || null);
    const json = (await res.json()) as T & { error?: { code?: string; message?: string } };
    if (!res.ok) throw Object.assign(new Error((json as { error?: { message?: string } }).error?.message ?? `stripe ${res.status}`), { stripeCode: (json as { error?: { code?: string } }).error?.code });
    return json;
  }

  async onboard(input: OnboardInput): Promise<{ providerPayeeRef: string; hostedUrl: string; displayHint: string | null }> {
    const account = await this.call<{ id: string }>('POST', '/v1/accounts', { type: 'express', country: input.country, default_currency: input.currency.toLowerCase(), 'capabilities[transfers][requested]': 'true', 'settings[payouts][schedule][interval]': 'manual', 'metadata[payee_id]': input.payeeId }, { 'Idempotency-Key': input.idempotencyKey });
    const link = await this.call<{ url: string }>('POST', '/v1/account_links', { account: account.id, type: 'account_onboarding', return_url: input.returnUrl, refresh_url: input.refreshUrl });
    return { providerPayeeRef: account.id, hostedUrl: link.url, displayHint: null };
  }

  async continueOnboarding(providerPayeeRef: string, urls: { returnUrl: string; refreshUrl: string }): Promise<{ hostedUrl: string }> {
    const link = await this.call<{ url: string }>('POST', '/v1/account_links', { account: providerPayeeRef, type: 'account_onboarding', return_url: urls.returnUrl, refresh_url: urls.refreshUrl });
    return { hostedUrl: link.url };
  }

  async payeeStatus(providerPayeeRef: string): Promise<{ status: PayeeStatus; requirements: string[]; displayHint: string | null }> {
    const a = await this.call<{ payouts_enabled: boolean; requirements?: { currently_due?: string[]; disabled_reason?: string | null } }>('GET', `/v1/accounts/${providerPayeeRef}`);
    const due = a.requirements?.currently_due ?? [];
    const status: PayeeStatus = a.payouts_enabled ? 'ready' : a.requirements?.disabled_reason ? 'needs_attention' : due.length > 0 ? 'needs_attention' : 'verifying';
    return { status, requirements: due, displayHint: null };
  }

  async send(input: SendInput): Promise<SendResult> {
    const t = await this.call<{ id: string }>('POST', '/v1/transfers', { amount: Number(input.amountMinor), currency: input.currency.toLowerCase(), destination: input.providerPayeeRef, transfer_group: input.group, 'metadata[payout_attempt_id]': input.ourReference }, { 'Idempotency-Key': input.idempotencyKey });
    return { status: 'in_transit', providerObjectType: 'stripe_transfer', providerTransferRef: t.id, providerPayoutRef: null, destinationCurrency: input.destinationCurrency, occurredAt: new Date().toISOString() };
  }

  async lookupByReference(input: { idempotencyKey: string; ourReference: string; group: string; providerTransferRef: string | null }): Promise<SendResult | 'not_found'> {
    if (input.providerTransferRef) return this.getStatus(input.providerTransferRef);
    const list = await this.call<{ data: { id: string; metadata?: Record<string, string> }[] }>('GET', `/v1/transfers?transfer_group=${encodeURIComponent(input.group)}&limit=100`);
    const hit = list.data.find((t) => t.metadata?.['payout_attempt_id'] === input.ourReference);
    return hit ? { status: 'in_transit', providerObjectType: 'stripe_transfer', providerTransferRef: hit.id, destinationCurrency: 'GBP', occurredAt: new Date().toISOString() } : 'not_found';
  }

  async getStatus(providerTransferRef: string): Promise<SendResult> {
    const t = await this.call<{ id: string }>('GET', `/v1/transfers/${providerTransferRef}`);
    return { status: 'in_transit', providerObjectType: 'stripe_transfer', providerTransferRef: t.id, destinationCurrency: 'GBP', occurredAt: new Date().toISOString() };
  }

  async *listReportLines(window: { from: string; to: string }): AsyncIterable<NormalisedReportLine> {
    const created = Math.floor(Date.parse(window.from) / 1000);
    const createdLt = Math.floor(Date.parse(window.to) / 1000);
    let starting: string | undefined;
    for (;;) {
      const page = await this.call<{ data: { id: string; type: string; amount: number; fee: number; net: number; currency: string; created: number; source?: string }[]; has_more: boolean }>('GET', `/v1/balance_transactions?created[gte]=${created}&created[lt]=${createdLt}&limit=100${starting ? `&starting_after=${starting}` : ''}`);
      for (const r of page.data) {
        yield { externalId: r.id, reportSource: 'stripe_balance_transactions', entryType: r.type === 'transfer' ? 'transfer' : r.type === 'payout' ? 'payout' : r.type === 'stripe_fee' || r.type === 'transfer_fee' ? 'fee' : r.type === 'topup' ? 'topup' : 'other', direction: r.amount >= 0 ? 'credit' : 'debit', amountMinor: BigInt(Math.abs(r.amount)), feeMinor: BigInt(Math.abs(r.fee)), netMinor: BigInt(Math.abs(r.net)), currency: r.currency.toUpperCase(), providerObjectRef: r.source ?? null, ourReference: null, occurredAt: new Date(r.created * 1000).toISOString(), availableOn: null, raw: JSON.stringify(r) };
      }
      if (!page.has_more || page.data.length === 0) break;
      starting = page.data[page.data.length - 1]!.id;
    }
  }

  async getBalances(): Promise<ProviderBalance[]> {
    const b = await this.call<{ available: { amount: number; currency: string }[]; pending: { amount: number; currency: string }[] }>('GET', '/v1/balance');
    const pending = new Map(b.pending.map((p) => [p.currency, p.amount]));
    return b.available.map((a) => ({ currency: a.currency.toUpperCase(), availableMinor: BigInt(a.amount), pendingMinor: BigInt(pending.get(a.currency) ?? 0), asOf: new Date().toISOString() }));
  }

  async parseWebhook(rawBody: string, headers: Readonly<Record<string, string>>): Promise<NormalisedProviderEvent> {
    const header = headers['stripe-signature'] ?? headers['Stripe-Signature'] ?? '';
    const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=') as [string, string]));
    const t = parts['t'];
    const v1 = parts['v1'];
    if (!t || !v1) throw new WebhookSignatureError('missing Stripe-Signature');
    if (Math.abs(Date.now() / 1000 - Number(t)) > 300) throw new WebhookSignatureError('timestamp outside tolerance');
    const expected = await hmacSha256Hex(this.cfg.webhookSecret, `${t}.${rawBody}`);
    if (expected !== v1) throw new WebhookSignatureError('signature mismatch');
    const evt = JSON.parse(rawBody) as { id: string; type: string; created: number; data: { object: Record<string, unknown> } };
    const obj = evt.data.object;
    const occurredAt = new Date(evt.created * 1000).toISOString();
    if (evt.type.startsWith('payout.') || evt.type.startsWith('transfer.')) {
      const status: NormalisedProviderEvent['status'] = evt.type.endsWith('.paid') ? 'paid' : evt.type.endsWith('.failed') ? 'failed' : evt.type.endsWith('.reversed') ? 'returned' : 'in_transit';
      const base: NormalisedProviderEvent = { providerEventId: evt.id, kind: 'payout', occurredAt, providerTransferRef: String(obj['id']), ourReference: (obj['metadata'] as Record<string, string> | undefined)?.['payout_attempt_id'] ?? null, status };
      return status === 'failed' ? { ...base, failureCode: 'other' as FailureCode, providerFailureCode: String(obj['failure_code'] ?? '') } : base;
    }
    if (evt.type.startsWith('account.')) {
      const payouts = obj['payouts_enabled'] === true;
      return { providerEventId: evt.id, kind: 'payee', occurredAt, providerPayeeRef: String(obj['id']), payeeStatus: payouts ? 'ready' : 'needs_attention', requirements: ((obj['requirements'] as { currently_due?: string[] } | undefined)?.currently_due) ?? [] };
    }
    return { providerEventId: evt.id, kind: 'ignored', occurredAt };
  }
}
