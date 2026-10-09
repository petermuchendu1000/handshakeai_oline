/**
 * EmailPort for local development only: the Supabase stack's Mailpit catcher (`POST /api/v1/send`, Mailpit
 * ≥ 1.18). Never selected outside ENVIRONMENT=local. Belongs in @pantheons/adapters (reported).
 */
import 'server-only';
import type { EmailMessage, EmailPort } from '@pantheons/kernel';

export class MailpitEmailPort implements EmailPort {
  constructor(private readonly baseUrl: string) {}

  async send(message: EmailMessage): Promise<{ providerMessageId: string }> {
    const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/api/v1/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: message.from },
        To: message.to.map((email) => ({ Email: email })),
        Subject: message.subject,
        Text: message.text,
        HTML: message.html,
        Headers: { 'X-Idempotency-Key': message.idempotencyKey },
      }),
    });
    if (!response.ok) throw new Error(`mailpit send failed with HTTP ${response.status}`);
    const body = (await response.json()) as { ID?: string };
    return { providerMessageId: body.ID ?? message.idempotencyKey };
  }
}
