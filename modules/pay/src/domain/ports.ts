/**
 * Ports used only by 17 (37 §8): the payout rail ACL of ADR-0004 §8 / 17 §8, the ECB reference-rate source, and the
 * sealing, storage and PDF rendering of documents. Implemented in infra/; tests and local dev use the fakes.
 */
import type { FailureCode, Rail } from './types';

export interface SendInput {
  readonly attemptId: string;
  /** `pyt_<id>`: Stripe `Idempotency-Key`; Wise `customerTransactionId` in UUID form. */
  readonly idempotencyKey: string;
  readonly providerPayeeRef: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  /** Typed attempt id put in provider metadata / Wise reference. */
  readonly ourReference: string;
  /** Run typed id: Stripe `transfer_group`. */
  readonly group: string;
  readonly destinationCurrency: string;
}

export interface SendResult {
  readonly status: 'submitted' | 'in_transit' | 'paid' | 'failed';
  readonly providerObjectType: 'stripe_transfer' | 'stripe_outbound_payment' | 'wise_transfer';
  readonly providerTransferRef: string | null;
  readonly providerPayoutRef?: string | null;
  readonly failureCode?: FailureCode;
  readonly providerFailureCode?: string;
  readonly destinationAmountMinor?: bigint;
  readonly destinationCurrency?: string;
  readonly providerFxRate?: string;
  readonly feeMinor?: bigint;
  readonly feeCurrency?: string;
  readonly occurredAt?: string;
}

/** The provider could not be reached or answered ambiguously: the attempt becomes `unknown` (17 §4.5 item 3). */
export class RailUnavailableError extends Error {
  override readonly name = 'RailUnavailableError';
  constructor(message: string, readonly retryAfterSeconds: number | null = null) {
    super(message);
  }
}

export interface NormalisedReportLine {
  readonly externalId: string;
  readonly reportSource: 'stripe_balance_transactions' | 'stripe_connected_payouts' | 'stripe_outbound_payments' | 'wise_balance_statement';
  readonly entryType: 'transfer' | 'transfer_reversal' | 'payout' | 'payout_failure' | 'outbound_payment' | 'outbound_return' | 'fee' | 'topup' | 'fx_conversion' | 'adjustment' | 'other';
  readonly direction: 'debit' | 'credit';
  readonly amountMinor: bigint;
  readonly feeMinor: bigint;
  readonly netMinor: bigint;
  readonly currency: string;
  readonly providerObjectRef: string | null;
  readonly ourReference: string | null;
  readonly occurredAt: string;
  readonly availableOn: string | null;
  /** The raw row, kept in storage and hashed (17 §2.2.8). */
  readonly raw: string;
}

export interface NormalisedProviderEvent {
  readonly providerEventId: string;
  readonly kind: 'payout' | 'payee' | 'tax_form' | 'tax_document' | 'ignored';
  readonly occurredAt: string;
  /** payout */
  readonly ourReference?: string | null;
  readonly providerTransferRef?: string | null;
  readonly status?: 'submitted' | 'in_transit' | 'paid' | 'failed' | 'returned';
  readonly failureCode?: FailureCode;
  readonly providerFailureCode?: string;
  readonly feeMinor?: bigint;
  /** payee / tax */
  readonly providerPayeeRef?: string;
  readonly payeeStatus?: PayeeStatus;
  readonly requirements?: readonly string[];
  readonly taxStatus?: 'validating' | 'valid' | 'invalid';
  readonly taxDocument?: { readonly providerRef: string; readonly taxYear: number; readonly form: '1099_nec' };
}

export type PayeeStatus = 'pending' | 'verifying' | 'ready' | 'needs_attention' | 'disabled';

export interface ProviderBalance {
  readonly currency: string;
  readonly availableMinor: bigint;
  readonly pendingMinor: bigint;
  readonly asOf: string;
}

export interface OnboardInput {
  readonly payeeId: string;
  readonly practitionerRef: string;
  readonly country: string;
  readonly currency: string;
  readonly returnUrl: string;
  readonly refreshUrl: string;
  /** Idempotency key for the account or recipient creation. */
  readonly idempotencyKey: string;
}

/** ADR-0004 §8 PayoutRail, as 17 §8 uses it. Every method that moves money takes an idempotency key. */
export interface PayoutRail {
  readonly rail: Rail;
  onboard(input: OnboardInput): Promise<{ providerPayeeRef: string; hostedUrl: string; displayHint: string | null }>;
  /** A fresh hosted link for an existing payee (Stripe account links expire). */
  continueOnboarding(providerPayeeRef: string, urls: { returnUrl: string; refreshUrl: string }): Promise<{ hostedUrl: string }>;
  payeeStatus(providerPayeeRef: string): Promise<{ status: PayeeStatus; requirements: string[]; displayHint: string | null }>;
  send(input: SendInput): Promise<SendResult>;
  lookupByReference(input: { idempotencyKey: string; ourReference: string; group: string; providerTransferRef: string | null }): Promise<SendResult | 'not_found'>;
  getStatus(providerTransferRef: string): Promise<SendResult>;
  listReportLines(window: { from: string; to: string }): AsyncIterable<NormalisedReportLine>;
  getBalances(): Promise<ProviderBalance[]>;
  /** Verifies the signature before parsing (17 §4.5 item 5); throws WebhookSignatureError. */
  parseWebhook(rawBody: string, headers: Readonly<Record<string, string>>): Promise<NormalisedProviderEvent>;
}

export class WebhookSignatureError extends Error {
  override readonly name = 'WebhookSignatureError';
}

/** Resolves the adapter for a provider account (secrets named by `provider_accounts.secrets_ref`). */
export interface RailResolver {
  forAccount(account: { id: string; provider: 'stripe' | 'wise'; product: 'connect' | 'global_payouts' | 'wise_business'; externalAccountRef: string; currency: string; mode: 'test' | 'live'; secretsRef: string }): PayoutRail;
}

/** ECB euro reference rates (17 §8, 35 R-153): display and estimates only, never pricing. */
export interface FxReferencePort {
  fetch(pairs: readonly { base: string; quote: string }[]): Promise<{ base: string; quote: string; rate: string; fetchedAt: string }[]>;
}

/** `age` (X25519) sealing to `FILES_AGE_IDENTITY_V<n>` (ADR-0017, 35 R-078): plaintext never leaves unsealed. */
export interface SensitiveObjectSealer {
  readonly recipientRef: string;
  seal(plaintext: Uint8Array): Promise<Uint8Array>;
}

/** Private object storage for the `statements` and `tax-forms` buckets and raw provider reports. */
export interface PayObjectStore {
  put(bucket: string, path: string, body: Uint8Array, contentType: string): Promise<void>;
}
