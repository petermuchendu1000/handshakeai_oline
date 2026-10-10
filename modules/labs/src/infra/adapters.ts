/**
 * Provider adapters for module 13's ports (13 §8). Each fails closed (`LABS.DEPENDENCY_UNAVAILABLE`) on a provider
 * error; none is called inside a transaction. Credentials come from the composition root (environment), never here.
 *
 *   TurnstileBotCheck        Cloudflare Turnstile siteverify (02 row 14); no secret configured → `unavailable`
 *                            (13 §8: accept with the stricter per-IP limit).
 *   CalcomCalendar           Cal.com API v2 (`cal-api-version: 2026-02-25`): GET /v2/bookings/{uid}; the booking link
 *                            carries the lead reference as `metadata[lead_ref]`.
 *   TypedInAppSigning        Fallback signer adapter: no external envelope; every signer signs in L-03 with a typed
 *                            name (Documenso is documented but has no credentials yet; reported).
 *   FakeBilling              Deterministic in-memory Stripe stand-in for local and tests (no Stripe credentials yet).
 *   UnavailableBilling       Production without Stripe: every call fails closed; invoices still work internally.
 */
import { ok, type Result } from '@pantheons/kernel';
import { labsFail } from '../domain/errors';
import type { BillingPort, BotCheckPort, CalendarBooking, CalendarPort, DocumentSigningPort } from '../domain/ports';

type Fetch = typeof fetch;

export class TurnstileBotCheck implements BotCheckPort {
  constructor(private readonly secret: string | null, private readonly fetcher: Fetch = fetch) {}
  async verify(token: string | null, ip: string | null): Promise<'passed' | 'failed' | 'unavailable'> {
    if (!this.secret) return 'unavailable';
    if (!token) return 'failed';
    try {
      const body = new URLSearchParams({ secret: this.secret, response: token });
      if (ip) body.set('remoteip', ip);
      const res = await this.fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
      if (!res.ok) return 'unavailable';
      const json = (await res.json()) as { success?: unknown };
      return json.success === true ? 'passed' : 'failed';
    } catch {
      return 'unavailable';
    }
  }
}

export const CALCOM_API_VERSION = '2026-02-25';

export class CalcomCalendar implements CalendarPort {
  constructor(
    private readonly config: { apiKey: string | null; bookingPageUrl: string | null },
    private readonly fetcher: Fetch = fetch,
  ) {}

  bookingUrl(leadRef: string): string | null {
    if (!this.config.bookingPageUrl) return null;
    const url = new URL(this.config.bookingPageUrl);
    url.searchParams.set('metadata[lead_ref]', leadRef);
    return url.toString();
  }

  async getBooking(bookingUid: string): Promise<Result<CalendarBooking>> {
    if (!this.config.apiKey) return labsFail('DEPENDENCY_UNAVAILABLE', { provider: 'calcom', reason: 'not_configured' });
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(bookingUid)) return labsFail('NOT_FOUND');
    try {
      const res = await this.fetcher(`https://api.cal.com/v2/bookings/${encodeURIComponent(bookingUid)}`, {
        headers: { authorization: `Bearer ${this.config.apiKey}`, 'cal-api-version': CALCOM_API_VERSION },
      });
      if (res.status === 404) return labsFail('NOT_FOUND');
      if (!res.ok) return labsFail('DEPENDENCY_UNAVAILABLE', { provider: 'calcom', status: res.status });
      const json = (await res.json()) as { data?: { uid?: unknown; start?: unknown; status?: unknown; metadata?: Record<string, unknown> | null } };
      const d = json.data;
      if (!d || typeof d.uid !== 'string' || typeof d.start !== 'string') return labsFail('DEPENDENCY_UNAVAILABLE', { provider: 'calcom', reason: 'shape' });
      const status = d.status === 'accepted' || d.status === 'pending' || d.status === 'cancelled' || d.status === 'rejected' ? d.status : 'other';
      const leadRef = typeof d.metadata?.['lead_ref'] === 'string' ? (d.metadata['lead_ref'] as string) : null;
      return ok({ uid: d.uid, startsAt: d.start, status, leadRef });
    } catch {
      return labsFail('DEPENDENCY_UNAVAILABLE', { provider: 'calcom', reason: 'network' });
    }
  }
}

export class TypedInAppSigning implements DocumentSigningPort {
  readonly kind = 'typed_in_app' as const;
  async createEnvelope(): Promise<Result<{ useInAppSignature: true }>> {
    return ok({ useInAppSignature: true as const });
  }
  async voidEnvelope(): Promise<Result<void>> {
    return ok(undefined);
  }
  async fetchCompleted(): Promise<Result<never>> {
    return labsFail('NOT_FOUND', { provider: 'typed_in_app' });
  }
}

export class FakeBilling implements BillingPort {
  readonly kind = 'fake' as const;
  private readonly customers = new Map<string, string>();
  private readonly invoices = new Map<string, { status: 'open' | 'paid' | 'void'; amountPaidMinor: bigint }>();
  async upsertCustomer(input: { billingAccountId: string; providerCustomerRef: string | null }): Promise<Result<{ providerCustomerRef: string }>> {
    const ref = input.providerCustomerRef ?? this.customers.get(input.billingAccountId) ?? `cus_fake_${input.billingAccountId.replace(/-/g, '').slice(0, 16)}`;
    this.customers.set(input.billingAccountId, ref);
    return ok({ providerCustomerRef: ref });
  }
  async createInvoice(input: { invoiceId: string }): Promise<Result<{ providerInvoiceRef: string; hostedInvoiceUrl: string | null }>> {
    const ref = `in_fake_${input.invoiceId.replace(/-/g, '').slice(0, 16)}`;
    if (!this.invoices.has(ref)) this.invoices.set(ref, { status: 'open', amountPaidMinor: 0n });
    return ok({ providerInvoiceRef: ref, hostedInvoiceUrl: null });
  }
  async voidInvoice(ref: string): Promise<Result<void>> {
    const i = this.invoices.get(ref);
    if (i) i.status = 'void';
    return ok(undefined);
  }
  async invoiceState(ref: string): Promise<Result<{ status: 'open' | 'paid' | 'void'; amountPaidMinor: bigint }>> {
    const i = this.invoices.get(ref);
    return i ? ok({ ...i }) : labsFail('NOT_FOUND');
  }
}

export class UnavailableBilling implements BillingPort {
  readonly kind = 'stripe' as const;
  private fail(): Promise<Result<never>> {
    return Promise.resolve(labsFail('DEPENDENCY_UNAVAILABLE', { provider: 'stripe', reason: 'not_configured' }));
  }
  upsertCustomer = () => this.fail();
  createInvoice = () => this.fail();
  voidInvoice = () => this.fail();
  invoiceState = () => this.fail();
}
