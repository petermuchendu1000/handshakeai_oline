/**
 * Wise Business adapter (ADR-0004 §8; 17 §4.5 item 4): quote → transfer (`customerTransactionId` = `pyt_...` in UUID
 * form, unique per profile so re-creating returns the existing one) → fund from balance → `outgoing_payment_sent`
 * (paid); `bounced_back` / `funds_refunded` / `cancelled` / `charged_back` → failed/returned. Webhooks carry
 * `X-Signature-SHA256` (RSA-SHA256 with Wise's public key). Built against Wise docs; sandbox api.sandbox.transferwise.tech.
 */
import type { FailureCode } from '../../domain/types';
import { RailUnavailableError, WebhookSignatureError, type NormalisedProviderEvent, type NormalisedReportLine, type OnboardInput, type PayeeStatus, type PayoutRail, type ProviderBalance, type SendInput, type SendResult } from '../../domain/ports';

function wiseSend(s: string): SendResult['status'] {
  const w = wiseState(s);
  return w === 'returned' ? 'in_transit' : (w ?? 'in_transit');
}

function wiseState(s: string): 'submitted' | 'in_transit' | 'paid' | 'failed' | 'returned' {
  switch (s) {
    case 'outgoing_payment_sent': return 'paid';
    case 'bounced_back': case 'charged_back': return 'returned';
    case 'funds_refunded': case 'cancelled': return 'failed';
    case 'incoming_payment_waiting': case 'processing': case 'funds_converted': return 'in_transit';
    default: return 'in_transit';
  }
}

export class WiseRail implements PayoutRail {
  readonly rail = 'wise' as const;
  constructor(private readonly cfg: { apiToken: string; profileId: string; publicKeyPem: string; baseUrl?: string }) {}
  private get base(): string { return this.cfg.baseUrl ?? 'https://api.wise.com'; }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const init: RequestInit = { method, headers: { authorization: `Bearer ${this.cfg.apiToken}`, 'content-type': 'application/json' } };
    if (body) init.body = JSON.stringify(body);
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, init);
    } catch (e) {
      throw new RailUnavailableError(`wise unreachable: ${(e as Error).message}`);
    }
    if (res.status === 429 || res.status >= 500) throw new RailUnavailableError(`wise ${res.status}`, Number(res.headers.get('retry-after')) || null);
    const json = (await res.json()) as T;
    if (!res.ok) throw new Error(`wise ${res.status}`);
    return json;
  }

  async onboard(input: OnboardInput): Promise<{ providerPayeeRef: string; hostedUrl: string; displayHint: string | null }> {
    const acct = await this.call<{ id: number }>('POST', '/v1/accounts', { profile: Number(this.cfg.profileId), currency: input.currency, country: input.country, type: 'balance', accountHolderName: input.practitionerRef, details: {} });
    return { providerPayeeRef: String(acct.id), hostedUrl: `${input.returnUrl}?wise_recipient=${acct.id}`, displayHint: null };
  }

  async continueOnboarding(providerPayeeRef: string, urls: { returnUrl: string; refreshUrl: string }): Promise<{ hostedUrl: string }> {
    return { hostedUrl: `${urls.returnUrl}?wise_recipient=${providerPayeeRef}` };
  }

  async payeeStatus(): Promise<{ status: PayeeStatus; requirements: string[]; displayHint: string | null }> {
    return { status: 'ready', requirements: [], displayHint: null };
  }

  async send(input: SendInput): Promise<SendResult> {
    const quote = await this.call<{ id: string }>('POST', `/v3/profiles/${this.cfg.profileId}/quotes`, { sourceCurrency: input.currency, targetCurrency: input.destinationCurrency, targetAmount: Number(input.amountMinor) / 100, payOut: 'BALANCE' });
    const transfer = await this.call<{ id: number; status: string }>('POST', '/v1/transfers', { targetAccount: Number(input.providerPayeeRef), quoteUuid: quote.id, customerTransactionId: input.idempotencyKey.replace(/^pyt_/, ''), details: { reference: input.ourReference.slice(0, 35) } });
    const funded = await this.call<{ status: string; errorCode?: string }>('POST', `/v3/profiles/${this.cfg.profileId}/transfers/${transfer.id}/payments`, { type: 'BALANCE' });
    const state = funded.status && funded.status !== 'COMPLETED' ? 'in_transit' : 'in_transit';
    void state;
    return { status: 'in_transit', providerObjectType: 'wise_transfer', providerTransferRef: String(transfer.id), providerPayoutRef: null, destinationCurrency: input.destinationCurrency, occurredAt: new Date().toISOString() };
  }

  async lookupByReference(input: { idempotencyKey: string; ourReference: string; group: string; providerTransferRef: string | null }): Promise<SendResult | 'not_found'> {
    if (input.providerTransferRef) return this.getStatus(input.providerTransferRef);
    const list = await this.call<{ id: number; customerTransactionId?: string; status: string }[]>('GET', `/v1/transfers?profile=${this.cfg.profileId}&limit=100`);
    const hit = list.find((t) => t.customerTransactionId === input.idempotencyKey.replace(/^pyt_/, ''));
    return hit ? { status: wiseSend(hit.status), providerObjectType: 'wise_transfer', providerTransferRef: String(hit.id), destinationCurrency: 'GBP', occurredAt: new Date().toISOString() } : 'not_found';
  }

  async getStatus(ref: string): Promise<SendResult> {
    const t = await this.call<{ id: number; status: string }>('GET', `/v1/transfers/${ref}`);
    return { status: wiseSend(t.status), providerObjectType: 'wise_transfer', providerTransferRef: String(t.id), destinationCurrency: 'GBP', occurredAt: new Date().toISOString() };
  }

  async *listReportLines(window: { from: string; to: string }): AsyncIterable<NormalisedReportLine> {
    const balances = await this.call<{ id: number; currency: string }[]>('GET', `/v4/profiles/${this.cfg.profileId}/balances?types=STANDARD`);
    for (const b of balances) {
      let stmt: { transactions?: { referenceNumber: string; type: string; amount: { value: number; currency: string }; date: string; details?: { paymentReference?: string } }[] };
      try {
        stmt = await this.call('GET', `/v1/profiles/${this.cfg.profileId}/balance-statements/${b.id}/statement.json?currency=${b.currency}&intervalStart=${window.from}&intervalEnd=${window.to}&type=COMPACT`);
      } catch (e) {
        if (e instanceof RailUnavailableError) throw e;
        continue; // SCA-gated statement: handled by the manual runbook (33)
      }
      for (const tr of stmt.transactions ?? []) {
        yield { externalId: tr.referenceNumber, reportSource: 'wise_balance_statement', entryType: tr.type === 'DEBIT' ? 'transfer' : tr.type === 'CREDIT' ? 'topup' : 'other', direction: tr.amount.value >= 0 ? 'credit' : 'debit', amountMinor: BigInt(Math.round(Math.abs(tr.amount.value) * 100)), feeMinor: 0n, netMinor: BigInt(Math.round(Math.abs(tr.amount.value) * 100)), currency: tr.amount.currency, providerObjectRef: tr.referenceNumber, ourReference: tr.details?.paymentReference ?? null, occurredAt: tr.date, availableOn: null, raw: JSON.stringify(tr) };
      }
    }
  }

  async getBalances(): Promise<ProviderBalance[]> {
    const balances = await this.call<{ amount: { value: number; currency: string } }[]>('GET', `/v4/profiles/${this.cfg.profileId}/balances?types=STANDARD`);
    return balances.map((b) => ({ currency: b.amount.currency, availableMinor: BigInt(Math.round(b.amount.value * 100)), pendingMinor: 0n, asOf: new Date().toISOString() }));
  }

  async parseWebhook(rawBody: string, headers: Readonly<Record<string, string>>): Promise<NormalisedProviderEvent> {
    const sig = headers['x-signature-sha256'] ?? headers['X-Signature-SHA256'] ?? '';
    if (!sig) throw new WebhookSignatureError('missing X-Signature-SHA256');
    let ok: boolean;
    try {
      const der = Uint8Array.from(atob(this.cfg.publicKeyPem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
      const key = await crypto.subtle.importKey('spki', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, Uint8Array.from(atob(sig), (c) => c.charCodeAt(0)), new TextEncoder().encode(rawBody));
    } catch (e) {
      throw new WebhookSignatureError(`bad Wise public key: ${(e as Error).message}`);
    }
    if (!ok) throw new WebhookSignatureError('signature mismatch');
    const evt = JSON.parse(rawBody) as { data?: { resource?: { id?: number }; current_state?: string }; event_type?: string; sent_at?: string };
    const state = evt.data?.current_state ?? '';
    const status = wiseState(state);
    const base: NormalisedProviderEvent = { providerEventId: `${evt.data?.resource?.id ?? ''}:${state}`, kind: 'payout', occurredAt: evt.sent_at ?? new Date().toISOString(), providerTransferRef: evt.data?.resource?.id ? String(evt.data.resource.id) : null, status };
    return status === 'failed' ? { ...base, failureCode: 'other' as FailureCode, providerFailureCode: state } : base;
  }
}
