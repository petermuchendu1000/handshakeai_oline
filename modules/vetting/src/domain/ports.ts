/**
 * Vetting's provider ports (12 §8; 33 §2.3: ports are interfaces injected by the composition root). Flows call them
 * before or after a transaction, never inside one (00 §10). Every port fails soft: the module keeps working
 * without it (no AI summary, written screening instead of live) and says so on the page.
 */

/**
 * Text generation behind the LLM shared with 11's CV parser (Cloudflare Workers AI per ADR-0012). The shared
 * adapter is the profile builder's; until it exists the composition root supplies `unavailableTextGeneration`
 * and tests a fake. Output is JSON text; the caller validates it.
 */
export interface TextGenerationPort {
  generateJson(request: { readonly purpose: 'vetting.ai_assist'; readonly system: string; readonly user: string; readonly maxOutputTokens: number }): Promise<
    { readonly ok: true; readonly model: string; readonly text: string } | { readonly ok: false; readonly failure: 'unavailable' | 'rejected' }
  >;
}

/** Cal.com (02 row 26) for live-person screening bookings (v1). */
export interface SchedulingPort {
  readonly configured: boolean;
  /** Booking page for the attempt; the booking webhook carries `attempt_id` back as metadata. */
  bookingLink(input: { attemptId: string; locale: string }): string | null;
  /** Verifies a webhook signature and returns the booking facts, or null when the signature is invalid. */
  verifyWebhook(rawBody: string, signature: string | null): Promise<BookingFacts | null>;
}

export interface BookingFacts {
  readonly kind: 'created' | 'cancelled' | 'rescheduled';
  readonly bookingRef: string;
  readonly attemptId: string;
  readonly scheduledAt: string;
  readonly interviewerEmailSha256: string | null;
}

/** LiveKit (02 row 30) rooms for live-person and AI-assisted screening (v1). */
export interface ScreeningRoomPort {
  readonly configured: boolean;
  createRoom(conversationId: string): Promise<{ ok: true; roomRef: string } | { ok: false }>;
  issueToken(input: { roomRef: string; identity: string; canPublish: boolean }): Promise<{ ok: true; token: string; url: string } | { ok: false }>;
  /** The recording LiveKit wrote to the staging prefix, when the room is finished. */
  stagingRecordingPath(roomRef: string): string;
}

/**
 * `age` (X25519) sealing to `FILES_AGE_IDENTITY_V<n>` for `pii:sensitive` objects (35 R-078). 26 owns the shared
 * implementation; vetting depends only on this interface. Plaintext never leaves the server unsealed.
 */
export interface SensitiveObjectSealer {
  readonly recipientRef: string;
  seal(plaintext: Uint8Array): Promise<Uint8Array>;
}

/** Private object storage for the `screening` bucket and LiveKit's staging prefix. */
export interface ScreeningObjectStore {
  read(bucket: string, path: string): Promise<Uint8Array | null>;
  put(bucket: string, path: string, body: Uint8Array, contentType: string): Promise<void>;
  remove(bucket: string, path: string): Promise<void>;
}

/** Cloudflare Turnstile (02 row 14) for the anonymous E-01 form. */
export interface BotCheckPort {
  verify(token: string | null, ip: string | null): Promise<'passed' | 'failed' | 'unavailable'>;
}
