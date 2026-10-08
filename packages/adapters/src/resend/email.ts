/**
 * Resend (02 row 9): `POST https://api.resend.com/emails` with `Idempotency-Key` (keys expire after
 * 24 h, Resend docs checked 8 Oct 2026). The message ID is the idempotency key (22 DeliverMessage).
 */
import type { EmailMessage, EmailPort } from '@pantheons/kernel';
import { ProviderError, defaultFetch, type FetchLike } from '../http';

export const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

export class ResendEmailPort implements EmailPort {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: FetchLike = defaultFetch,
  ) {}

  async send(message: EmailMessage): Promise<{ providerMessageId: string }> {
    const response = await this.fetchImpl(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.idempotencyKey },
      body: JSON.stringify({
        from: message.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.replyTo !== undefined ? { reply_to: message.replyTo } : {}),
        ...(message.headers !== undefined ? { headers: message.headers } : {}),
      }),
    });
    if (!response.ok) throw new ProviderError('resend', 'send_email', response.status);
    const body = (await response.json()) as { id?: unknown };
    if (typeof body.id !== 'string') throw new ProviderError('resend', 'send_email', 0);
    return { providerMessageId: body.id };
  }
}
