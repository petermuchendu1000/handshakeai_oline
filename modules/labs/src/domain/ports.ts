/**
 * Ports used only by module 13 (37 §8): implemented in `infra/` and supplied by the composition root through
 * `apps/web/src/server/labs-runtime.ts`; tests supply fakes. No provider is called inside a transaction (00 §10).
 */
import type { Result } from '@pantheons/kernel';

/** Cloudflare Turnstile (02 row 14) for M-43. `unavailable` = verification outage (accept with a stricter limit, §8). */
export interface BotCheckPort {
  verify(token: string | null, ip: string | null): Promise<'passed' | 'failed' | 'unavailable'>;
}

/** Cal.com (02 row 26): the scoping-call booking link and booking lookups for the webhook ACL (13 §4.1 item 5). */
export interface CalendarPort {
  /** Booking page for a lead, carrying the lead reference as booking metadata; null when no event type is configured. */
  bookingUrl(leadRef: string): string | null;
  /** The booking as the provider holds it (the webhook body is never trusted on its own). */
  getBooking(bookingUid: string): Promise<Result<CalendarBooking>>;
}
export interface CalendarBooking {
  readonly uid: string;
  readonly startsAt: string;
  readonly status: 'accepted' | 'pending' | 'cancelled' | 'rejected' | 'other';
  /** `metadata.lead_ref` set through the booking link. */
  readonly leadRef: string | null;
}

/**
 * Lab-side document signing (13 §4.3 items 4–6, §8 `ESignatureProvider`). Documenso is the documented vendor (02
 * row 25); the in-app typed-signature adapter is the fallback: it creates no external envelope and routes every
 * external signer to a guest typed signature in L-03.
 */
export interface DocumentSigningPort {
  readonly kind: 'documenso' | 'typed_in_app';
  createEnvelope(input: { sowVersionId: string; contentSha256: string; pdfSha256: string | null; signerEmail: string; signerName: string; title: string }): Promise<Result<{ envelopeRef: string } | { useInAppSignature: true }>>;
  voidEnvelope(envelopeRef: string): Promise<Result<void>>;
  /** A completed envelope: the document hash and the signer's email hash (no address kept). */
  fetchCompleted(envelopeRef: string): Promise<Result<{ completedSha256: string; signerEmailSha256: string; completedFileBytes: Uint8Array | null }>>;
}

/** Stripe Invoicing + ACH (13 §8 `LabBillingProvider`, 02 row 24). Lines are aggregated; no practitioner data (X10). */
export interface BillingPort {
  readonly kind: 'stripe' | 'fake';
  upsertCustomer(input: { billingAccountId: string; providerCustomerRef: string | null; name: string; emails: readonly string[]; currency: string }): Promise<Result<{ providerCustomerRef: string }>>;
  createInvoice(input: {
    invoiceId: string;
    invoiceNumber: string;
    providerCustomerRef: string;
    currency: string;
    dueOn: string;
    lines: readonly { description: string; amountMinor: bigint }[];
    kind: 'invoice' | 'credit_note';
  }): Promise<Result<{ providerInvoiceRef: string; hostedInvoiceUrl: string | null }>>;
  voidInvoice(providerInvoiceRef: string): Promise<Result<void>>;
  /** Provider-side state for reconciliation (13 §7 `labs.reconcile_provider_invoices`). */
  invoiceState(providerInvoiceRef: string): Promise<Result<{ status: 'open' | 'paid' | 'void' | 'uncollectible' | 'draft'; amountPaidMinor: bigint }>>;
}

/** 26's `PdfRenderer` (02 row 35) as 13 consumes it for SOW PDFs; unwired until 26 ships the adapter. */
export interface SowPdfRendererPort {
  render(input: { html: string; title: string }): Promise<Result<{ bytes: Uint8Array; sha256: string }>>;
}

/** SHA-256 over UTF-8 text, lowercase hex (WebCrypto in infra). */
export interface Sha256Port {
  hex(text: string): Promise<string>;
  hexBytes(bytes: Uint8Array): Promise<string>;
}
