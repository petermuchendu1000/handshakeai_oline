/**
 * Ports used only by 22 (37 §8): implemented in infra/ or by the composition root, faked in tests.
 */
export interface AddressHasher {
  /** Keyed SHA-256 of a normalised (trimmed, lower-cased) address, the same keyed hash 10 stores (R-070). */
  hash(normalisedAddress: string): Promise<string>;
}

export type HttpErrorClass = 'timeout' | 'dns' | 'tls' | 'connection';

export interface WebhookHttpResult {
  readonly statusCode: number | null;
  readonly errorClass: HttpErrorClass | null;
  readonly durationMs: number;
  /** First bytes of the receiver's response, for the lab's own debugging (≤ 200 chars). */
  readonly excerpt: string | null;
}

/** Outbound POST to a lab receiver, never inside a transaction (22 §4.6). */
export interface WebhookSender {
  post(url: string, headers: Readonly<Record<string, string>>, body: string, timeoutMs: number): Promise<WebhookHttpResult>;
}

export interface ReceivedEmail {
  readonly id: string;
  readonly from: string;
  readonly to: readonly string[];
  readonly subject: string | null;
  readonly text: string | null;
  readonly html: string | null;
  readonly messageId: string | null;
  readonly inReplyTo: string | null;
  readonly references: string | null;
  readonly authentication: { spf?: 'pass' | 'fail' | 'gray' | 'processing_failed' | 'unknown'; dkim?: 'pass' | 'fail' | 'gray' | 'processing_failed' | 'unknown'; dmarc?: 'pass' | 'fail' | 'gray' | 'processing_failed' | 'unknown' } | null;
  readonly attachmentCount: number;
  readonly sizeBytes: number;
}

/** Resend's REST API beyond sending (Receiving API, retrieve sent email for reconciliation). */
export interface ResendApi {
  getReceivedEmail(id: string): Promise<ReceivedEmail | null>;
  /** `last_event` of a sent email (`delivered`, `bounced`, …), or null when Resend no longer holds it (30 days). */
  getSentEmailStatus(providerMessageId: string): Promise<string | null>;
}

/** Supabase Realtime broadcast `notifications_changed` on `user:<id>` (signal only, 22 §2.2). */
export interface NotificationSignal {
  notificationsChanged(userIds: readonly string[]): Promise<void>;
}

/** v1 channels behind flags (S-29, D-52, D-81): no provider is contracted yet, so the default ports refuse. */
export interface SmsSender {
  send(to: string, text: string, idempotencyKey: string): Promise<{ providerMessageId: string }>;
}
export interface PushSender {
  send(subscription: { endpoint: string; keys: Record<string, string> }, text: string, idempotencyKey: string): Promise<{ providerMessageId: string }>;
}

export const unavailableSms: SmsSender = { send: () => Promise.reject(new Error('COMMS.SMS_PROVIDER_NOT_CONFIGURED')) };
export const unavailablePush: PushSender = { send: () => Promise.reject(new Error('COMMS.PUSH_PROVIDER_NOT_CONFIGURED')) };
