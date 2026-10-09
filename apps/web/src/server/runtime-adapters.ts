/**
 * Clock, IDs and the Resend EmailPort for the web Worker. These mirror `systemClock`, `webCryptoIds` and
 * `ResendEmailPort` of @pantheons/adapters, which does not typecheck under this app's DOM lib yet
 * (Uint8Array<ArrayBufferLike> vs BufferSource in runtime.ts; reported). Switch the imports back once fixed.
 */
import 'server-only';
import { instantFromEpochMs, uuidV7FromParts, webCryptoRandom, type Clock, type EmailMessage, type EmailPort, type IdGenerator } from '@pantheons/kernel';

export const systemClock: Clock = { now: () => instantFromEpochMs(Date.now()) };
export const webCryptoIds: IdGenerator = { newId: () => uuidV7FromParts(Date.now(), webCryptoRandom.bytes(10)) };

/** Resend `POST /emails` with `Idempotency-Key` (02 row 9); the message ID is the idempotency key. */
export class ResendEmailPort implements EmailPort {
  constructor(private readonly apiKey: string) {}

  async send(message: EmailMessage): Promise<{ providerMessageId: string }> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.idempotencyKey },
      body: JSON.stringify({ from: message.from, to: message.to, subject: message.subject, html: message.html, text: message.text }),
    });
    if (!response.ok) throw new Error(`resend.send_email failed with HTTP ${response.status}`);
    const body = (await response.json()) as { id?: unknown };
    if (typeof body.id !== 'string') throw new Error('resend.send_email returned no id');
    return { providerMessageId: body.id };
  }
}
