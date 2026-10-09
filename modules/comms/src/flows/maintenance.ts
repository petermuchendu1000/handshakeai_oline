/**
 * Provider-calling jobs and the public unsubscribe endpoint (22 §4.3, §4.9, §7).
 */
import { ok, type ActorContext, type Result } from '@pantheons/kernel';
import { ReconcileProviderStatus } from '../commands/reconcile-provider-status';
import { SendTestMessage } from '../commands/send-test-message';
import { Unsubscribe } from '../commands/unsubscribe';
import { CATEGORIES, type Category } from '../domain/catalogue';
import { verifyUnsubscribeToken } from '../domain/tokens';
import { runDeliverMessages } from './deliver-messages';
import { commsSystem, type CommsRuntime } from './runtime';

/** Job `comms.reconcile_provider_status` (hourly): ask Resend for `last_event` of emails stuck in `sent`. */
export async function runReconcileProviderStatus(rt: CommsRuntime, correlationId: string): Promise<Result<{ updated: number; unknown: number }>> {
  const system = commsSystem('comms.reconcile_provider_status', correlationId);
  const listed = await rt.command(ReconcileProviderStatus, system, {});
  if (!listed.ok) return listed;
  const results = [];
  for (const c of listed.value.candidates) {
    try {
      results.push({ messageId: c.messageId, lastEvent: await rt.resend.getSentEmailStatus(c.providerMessageId) });
    } catch {
      // Provider unreachable: try again next hour.
    }
  }
  if (results.length === 0) return ok({ updated: 0, unknown: 0 });
  const applied = await rt.command(ReconcileProviderStatus, system, { results });
  if (!applied.ok) return applied;
  return ok({ updated: applied.value.updated, unknown: applied.value.unknown });
}

/** `POST /unsubscribe` (RFC 8058 one-click) and the confirm form: verify the token, then turn off one cell. */
export async function unsubscribeWithToken(rt: CommsRuntime, actor: ActorContext, token: string): Promise<Result<{ category: string; channel: string }> | null> {
  const claim = await verifyUnsubscribeToken(rt.unsubscribeKey, token);
  if (claim === null || !(CATEGORIES as readonly string[]).includes(claim.category)) return null;
  return rt.command(Unsubscribe, actor, { userId: claim.userId, category: claim.category as Category, channel: claim.channel });
}

/** A-30 "Send test to me": queue the sample render to the editor, then send it straight away. */
export async function sendTestMessage(rt: CommsRuntime, actor: ActorContext, templateVersionId: string): Promise<Result<{ ref: string; sent: boolean }>> {
  const queued = await rt.command(SendTestMessage, actor, { templateVersionId });
  if (!queued.ok) return queued;
  const delivered = await runDeliverMessages(rt, actor.correlationId, [queued.value.messageId]);
  return ok({ ref: queued.value.ref, sent: delivered.ok && delivered.value.sent > 0 });
}
