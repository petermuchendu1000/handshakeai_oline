/**
 * Supabase Auth Send Email Hook (10 §4.1 step 5, 22 §4.7, 35 R-165). Path: `/api/webhooks/supabase-auth/send-email`
 * (10 §4.1 and 36 SB-13; 36 §6 item 3 resolves the conflict with 22's `/api/hooks/auth-email` in favour of 10).
 *
 * 1. Verify the Standard Webhooks signature before parsing (00 §14).
 * 2. Render with 22's published template (`comms.RenderAuthEmail` through the registry), or the compiled-in
 *    fallback when 22 has not registered it (10 §8, logged by the caller).
 * 3. Send through EmailPort inline (the hook must answer within the Auth hook timeout), idempotent per webhook id.
 * 4. RecordAuthEmailSent emits `iam.auth_email.sent` (no token in the payload, COM-14).
 * The body contains the OTP, so it is never stored (10 §4.1 step 5: no webhook_inbox row).
 */
import { systemActor, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { RecordAuthEmailSent } from '../commands/record-auth-email-sent';
import { verifyStandardWebhook } from '../domain/standard-webhooks';
import { renderFallbackAuthEmail, type RenderedAuthEmail } from '../infra/auth-email-template';
import { RenderAuthEmail } from '@pantheons/contracts/comms';
import type { IamRuntime } from './runtime';

const payloadSchema = z.object({
  user: z.object({ id: z.uuid(), email: z.email() }),
  email_data: z.object({
    token: z.string(),
    token_hash: z.string().min(1),
    redirect_to: z.string(),
    email_action_type: z.string(),
    site_url: z.string().optional(),
  }),
});

export type HookOutcome =
  | { readonly status: 200; readonly fallbackTemplate: boolean; readonly recorded: boolean }
  | { readonly status: 401; readonly reason: string }
  | { readonly status: 400; readonly reason: string }
  | { readonly status: 503; readonly reason: string };

/** Our confirm URL plus the token hash and type: the link the person clicks (S-02). */
export function confirmLink(redirectTo: string, tokenHash: string, type: string): string | null {
  let url: URL;
  try {
    url = new URL(redirectTo);
  } catch {
    return null;
  }
  if (url.pathname !== '/api/auth/confirm') return null;
  url.searchParams.set('token_hash', tokenHash);
  url.searchParams.set('type', type);
  return url.toString();
}

export async function handleSendEmailHook(
  rt: IamRuntime,
  input: { secret: string; headers: { id: string | null; timestamp: string | null; signature: string | null }; body: string; correlationId: string; validMinutes: number },
): Promise<HookOutcome> {
  const verdict = await verifyStandardWebhook({
    secret: input.secret,
    id: input.headers.id,
    timestamp: input.headers.timestamp,
    signatureHeader: input.headers.signature,
    body: input.body,
    nowSeconds: Math.floor(Date.parse(rt.clock.now()) / 1000),
  });
  if (verdict !== 'valid') return { status: 401, reason: verdict };
  let json: unknown;
  try {
    json = JSON.parse(input.body);
  } catch {
    return { status: 400, reason: 'body_not_json' };
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) return { status: 400, reason: 'payload_invalid' };
  const { user, email_data: data } = parsed.data;
  const link = confirmLink(data.redirect_to, data.token_hash, data.email_action_type);
  if (link === null) return { status: 400, reason: 'redirect_not_confirm_route' };
  const attemptId = new URL(link).searchParams.get('attempt');
  if (attemptId === null || !z.uuid().safeParse(attemptId).success) return { status: 400, reason: 'attempt_missing' };

  const system = systemActor('iam.send_auth_email', input.correlationId);
  const rendered: Result<z.output<typeof RenderAuthEmail.output>> = await rt.query(RenderAuthEmail, system, {
    actionType: data.email_action_type === 'email_change' ? 'email_change' : data.email_action_type === 'reauthentication' ? 'reauthentication' : 'magic_link',
    locale: 'en',
    code: data.token,
    link,
  });
  const fallbackTemplate = !rendered.ok;
  const email: RenderedAuthEmail = rendered.ok
    ? rendered.value
    : renderFallbackAuthEmail({ code: data.token, link, validMinutes: input.validMinutes, senderAddress: rt.emailFrom });

  let providerMessageId: string;
  try {
    const sent = await rt.email.send({
      from: rt.emailFrom,
      to: [user.email],
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: input.headers.id ?? attemptId,
    });
    providerMessageId = sent.providerMessageId;
  } catch {
    return { status: 503, reason: 'email_provider_failed' };
  }
  const recorded = await rt.command(RecordAuthEmailSent, system, {
    userId: user.id,
    attemptId,
    templateVersionId: email.templateVersionId,
    providerMessageId,
  });
  // The email is out; a failed record only loses 22's delivery bookkeeping, so the hook still answers 200.
  return { status: 200, fallbackTemplate, recorded: recorded.ok };
}
