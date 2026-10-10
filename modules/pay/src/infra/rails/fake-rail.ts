/**
 * FakeRail (17 §8; ADR-0004): the deterministic PayoutRail used everywhere until Stripe/Wise credentials exist
 * (02 §3). It records nothing external; it answers from the instruction so the attempt machine, webhooks and
 * reconciliation can be exercised end to end. Behaviour is seeded by the idempotency key (so a replay is stable) and
 * can be steered in tests by a prefix in `ourReference` (e.g. `fail:` → a failed send).
 */
import type { NormalisedProviderEvent, NormalisedReportLine, OnboardInput, PayeeStatus, PayoutRail, ProviderBalance, SendInput, SendResult } from '../../domain/ports';
import type { Rail } from '../../domain/types';

export class FakeRail implements PayoutRail {
  constructor(readonly rail: Rail, private readonly product: 'connect' | 'global_payouts' | 'wise_business' = 'connect') {}

  private objectType(): SendResult['providerObjectType'] {
    return this.product === 'connect' ? 'stripe_transfer' : this.product === 'global_payouts' ? 'stripe_outbound_payment' : 'wise_transfer';
  }

  async onboard(input: OnboardInput): Promise<{ providerPayeeRef: string; hostedUrl: string; displayHint: string | null }> {
    return { providerPayeeRef: `fake_${input.payeeId.replace(/-/g, '').slice(0, 24)}`, hostedUrl: `${input.returnUrl}?fake_onboarding=done`, displayHint: `${this.rail} · ${input.currency}` };
  }

  async continueOnboarding(providerPayeeRef: string, urls: { returnUrl: string; refreshUrl: string }): Promise<{ hostedUrl: string }> {
    return { hostedUrl: `${urls.returnUrl}?fake_onboarding=resume&p=${providerPayeeRef}` };
  }

  async payeeStatus(): Promise<{ status: PayeeStatus; requirements: string[]; displayHint: string | null }> {
    return { status: 'ready', requirements: [], displayHint: null };
  }

  async send(input: SendInput): Promise<SendResult> {
    const base: SendResult = { status: 'in_transit', providerObjectType: this.objectType(), providerTransferRef: `fk_tr_${input.idempotencyKey.slice(4, 20)}`, providerPayoutRef: this.product === 'connect' ? `fk_po_${input.idempotencyKey.slice(4, 16)}` : null, destinationCurrency: input.destinationCurrency, occurredAt: new Date().toISOString() };
    if (input.ourReference.startsWith('fail:')) return { ...base, status: 'failed', providerTransferRef: null, failureCode: 'invalid_account', providerFailureCode: 'fake_invalid_account' };
    return base;
  }

  async lookupByReference(input: { idempotencyKey: string; ourReference: string; group: string; providerTransferRef: string | null }): Promise<SendResult | 'not_found'> {
    if (input.ourReference.startsWith('lost:')) return 'not_found';
    return this.send({ attemptId: '', idempotencyKey: input.idempotencyKey, providerPayeeRef: '', amountMinor: 0n, currency: 'GBP', ourReference: input.ourReference, group: input.group, destinationCurrency: 'GBP' });
  }

  async getStatus(providerTransferRef: string): Promise<SendResult> {
    return { status: 'paid', providerObjectType: this.objectType(), providerTransferRef, occurredAt: new Date().toISOString(), destinationCurrency: 'GBP' };
  }

  async *listReportLines(): AsyncIterable<NormalisedReportLine> {
    // No external ledger in the fake; reconciliation against it finds nothing to match.
  }

  async getBalances(): Promise<ProviderBalance[]> {
    return [];
  }

  async parseWebhook(rawBody: string): Promise<NormalisedProviderEvent> {
    const body = JSON.parse(rawBody) as Record<string, unknown>;
    return { providerEventId: String(body['id'] ?? `fake_evt_${Date.now()}`), kind: 'payout', occurredAt: new Date().toISOString(), ourReference: (body['our_reference'] as string) ?? null, providerTransferRef: (body['provider_transfer_ref'] as string) ?? null, status: (body['status'] as NormalisedProviderEvent['status']) ?? 'paid' };
  }
}
