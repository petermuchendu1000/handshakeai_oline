/**
 * Lab webhook flows (22 §3.5, §4.6, L-17). Secrets are generated and envelope-encrypted here, before the command's
 * transaction; the plaintext is returned to the lab exactly once. Deliveries and pings are outbound POSTs from the
 * job worker, never inside a transaction; each attempt is recorded afterwards.
 *
 * Signed download URLs (22 §4.6) are not added yet: `platform.IssueSignedUrl` has no callable descriptor
 * [decided in build: payloads carry the pseudonymous ids; the lab fetches the batch through the API].
 */
import { formatTypedId, ok, uuidV7FromParts, webCryptoRandom, type ActorContext, type Result } from '@pantheons/kernel';
import { DeliverWebhook } from '../commands/deliver-webhook';
import { RecordWebhookAttempts } from '../commands/record-webhook-attempts';
import { RegisterWebhookEndpoint } from '../commands/register-webhook-endpoint';
import { RotateWebhookSecret } from '../commands/rotate-webhook-secret';
import { VerifyWebhookEndpoint } from '../commands/verify-webhook-endpoint';
import { GetWebhookSigningMaterial } from '../commands/webhook-signing-material';
import { base64ToBytes, bytesToBase64 } from '../domain/crypto';
import { newWebhookSecret, openSecret, sealSecret } from '../domain/secret-box';
import { signPayload } from '../domain/svix';
import { webhookBody, type WebhookEventType } from '../domain/webhooks';
import { commsSystem, nowSeconds, type CommsRuntime } from './runtime';

export const WEBHOOK_TIMEOUT_MS = 10_000;

interface Secrets {
  readonly current: string;
  readonly previous: string | null;
  readonly previousExpiresAt: string | null;
}

async function signatureHeader(rt: CommsRuntime, endpointId: string, secrets: Secrets, id: string, ts: number, body: string): Promise<string> {
  const current = await openSecret(rt.keys, endpointId, base64ToBytes(secrets.current));
  const signatures = [await signPayload(current, id, ts, body)];
  if (secrets.previous !== null && secrets.previousExpiresAt !== null && Date.parse(secrets.previousExpiresAt) > Date.parse(rt.clock.now())) {
    const previous = await openSecret(rt.keys, endpointId, base64ToBytes(secrets.previous));
    signatures.push(await signPayload(previous, id, ts, body));
  }
  return signatures.join(' ');
}

async function signedPost(rt: CommsRuntime, endpointId: string, url: string, secrets: Secrets, webhookId: string, body: string) {
  const ts = nowSeconds(rt.clock);
  const headers = {
    'content-type': 'application/json',
    'user-agent': 'PantheonsAI-Webhooks/1',
    'webhook-id': webhookId,
    'webhook-timestamp': String(ts),
    'webhook-signature': await signatureHeader(rt, endpointId, secrets, webhookId, ts, body),
  };
  return rt.webhooks.post(url, headers, body, WEBHOOK_TIMEOUT_MS);
}

/** L-17 "Add endpoint": returns the signing secret once (shown to the lab, never again). */
export async function registerWebhookEndpoint(
  rt: CommsRuntime,
  actor: ActorContext,
  input: { url: string; description: string | null; eventTypes: WebhookEventType[]; projectIds: string[] },
): Promise<Result<{ endpointId: string; secret: string; verified: boolean }>> {
  const endpointId = uuidV7FromParts(Date.parse(rt.clock.now()), webCryptoRandom.bytes(10));
  const secret = newWebhookSecret();
  const sealed = await sealSecret(rt.keys, endpointId, secret);
  const created = await rt.command(RegisterWebhookEndpoint, actor, { endpointId, ...input, secretCiphertextB64: bytesToBase64(sealed.ciphertext), secretKeyId: sealed.kekId });
  if (!created.ok) return created;
  const verified = await pingEndpoint(rt, actor, endpointId);
  return ok({ endpointId, secret, verified: verified.ok });
}

/** Signed `ping` to a pending endpoint; 2xx within 10 s activates it (22 §3.5). */
export async function pingEndpoint(rt: CommsRuntime, actor: ActorContext, endpointId: string): Promise<Result<{ endpointId: string; status: 'active' }>> {
  const material = await rt.command(GetWebhookSigningMaterial, actor, { endpointId });
  if (!material.ok) return material;
  const m = material.value;
  const pingId = formatTypedId('whd', uuidV7FromParts(Date.parse(rt.clock.now()), webCryptoRandom.bytes(10)));
  const body = webhookBody({ deliveryId: pingId, type: 'ping', createdAt: rt.clock.now(), data: { endpoint_id: formatTypedId('whe', endpointId), sent_at: rt.clock.now() } });
  const res = await signedPost(rt, endpointId, m.url, { current: m.current, previous: m.previous, previousExpiresAt: m.previousExpiresAt }, pingId, body);
  return rt.command(VerifyWebhookEndpoint, actor, { endpointId, ping: { statusCode: res.statusCode, durationMs: res.durationMs, errorClass: res.errorClass } });
}

/** L-17 "Rotate secret": the previous secret keeps signing until the overlap ends (22 §3.5). */
export async function rotateWebhookSecret(rt: CommsRuntime, actor: ActorContext, endpointId: string): Promise<Result<{ endpointId: string; secret: string }>> {
  const secret = newWebhookSecret();
  const sealed = await sealSecret(rt.keys, endpointId, secret);
  const r = await rt.command(RotateWebhookSecret, actor, { endpointId, secretCiphertextB64: bytesToBase64(sealed.ciphertext), secretKeyId: sealed.kekId });
  if (!r.ok) return r;
  return ok({ endpointId, secret });
}

/** Job `comms.deliver_webhooks` (every minute): claim due deliveries, POST each, record the attempts. */
export async function runDeliverWebhooks(rt: CommsRuntime, correlationId: string, deliveryIds?: readonly string[]): Promise<Result<{ succeeded: number; retrying: number; failed: number; disabled: number }>> {
  const system = commsSystem('comms.deliver_webhooks', correlationId);
  const claimed = await rt.command(DeliverWebhook, system, deliveryIds && deliveryIds.length > 0 ? { deliveryIds: [...deliveryIds] } : {});
  if (!claimed.ok) return claimed;
  const attempts = [];
  for (const d of claimed.value.claimed) {
    const webhookId = formatTypedId('whd', d.deliveryId);
    const body = webhookBody({ deliveryId: webhookId, type: d.eventType as WebhookEventType, createdAt: d.createdAt, data: d.payload });
    const requestedAt = rt.clock.now();
    let res;
    try {
      res = await signedPost(rt, d.endpointId, d.url, d.secret, webhookId, body);
    } catch {
      res = { statusCode: null, errorClass: 'connection' as const, durationMs: 0, excerpt: null };
    }
    attempts.push({ deliveryId: d.deliveryId, attemptNo: d.attemptNo, requestedAt, statusCode: res.statusCode, errorClass: res.errorClass, durationMs: res.durationMs, excerpt: res.excerpt });
  }
  if (attempts.length === 0) return ok({ succeeded: 0, retrying: 0, failed: 0, disabled: 0 });
  return rt.command(RecordWebhookAttempts, system, { attempts });
}
