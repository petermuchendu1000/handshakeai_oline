/**
 * comms.RecordWebhookAttempts (22 §3.4, §3.5): one attempt row per POST; 2xx → succeeded (streak reset,
 * comms.webhook.delivered); 429/5xx/timeout → retrying with backoff while attempts and age allow; other 4xx or
 * exhausted → failed (comms.webhook.failed); 410 or a long failure streak → the endpoint is disabled. System only.
 */
import { CommsWebhookDelivered, CommsWebhookFailed } from '@pantheons/contracts/comms';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { classifyAttempt, shouldDisable, webhookRetryAt, type ErrorClass } from '../domain/webhooks';
import { readNumbers } from '../infra/parameters';
import { endpointById, firstFailureOfStreak, insertAttempt, setFailureStreak, updateDelivery, deliveryById } from '../infra/webhooks-repo';
import { isCommsSystem } from './authorize';
import { disableEndpoint } from './change-webhook-endpoint';

export const RecordWebhookAttempts = defineCommand({
  name: 'comms.RecordWebhookAttempts',
  input: z.object({
    attempts: z.array(
      z.object({
        deliveryId: z.uuid(),
        attemptNo: z.number().int().positive(),
        requestedAt: z.string(),
        statusCode: z.number().int().nullable(),
        errorClass: z.enum(['timeout', 'dns', 'tls', 'connection']).nullable(),
        durationMs: z.number().int().nonnegative(),
        excerpt: z.string().nullable(),
      }),
    ),
  }),
  output: z.object({ succeeded: z.number().int(), retrying: z.number().int(), failed: z.number().int(), disabled: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    const p = await readNumbers(ctx, ['comms.webhook_max_attempts', 'comms.webhook_disable_after_failures']);
    if (!p.ok) return p;
    const counts = { succeeded: 0, retrying: 0, failed: 0, disabled: 0 };
    for (const a of input.attempts) {
      const d = await deliveryById(ctx.tx, a.deliveryId);
      if (d === null || d.status !== 'delivering') continue;
      const endpoint = await endpointById(ctx.tx, d.endpointId);
      if (endpoint === null) continue;
      const verdict = classifyAttempt(a.statusCode, a.errorClass as ErrorClass | null);
      const result = await ctx.asWriter('comms', async (w) => {
        await insertAttempt(w, { labOrgId: d.labOrgId, deliveryId: d.id, attemptNo: a.attemptNo, requestedAt: a.requestedAt, statusCode: a.statusCode, durationMs: a.durationMs, errorClass: verdict.errorClass, excerpt: a.excerpt });
        if (verdict.outcome === 'success') {
          await updateDelivery(w, d.id, ['delivering'], 'succeeded', { statusCode: a.statusCode, succeeded: true });
          await setFailureStreak(w, endpoint.id, 0);
          const e = await ctx.emit(CommsWebhookDelivered, { delivery_id: formatTypedId('whd', d.id), endpoint_id: formatTypedId('whe', endpoint.id), event_type: d.eventType }, { aggregateId: endpoint.id, tenantId: d.labOrgId });
          return e.ok ? ('succeeded' as const) : e;
        }
        const streak = endpoint.failureStreak + 1;
        await setFailureStreak(w, endpoint.id, streak);
        const tooOld = Date.parse(ctx.now) - d.createdAt.getTime() >= 24 * 3600_000;
        const canRetry = verdict.outcome === 'retry' && a.attemptNo < p.value['comms.webhook_max_attempts'] && !tooOld;
        if (canRetry) {
          await updateDelivery(w, d.id, ['delivering'], 'retrying', { statusCode: a.statusCode, errorClass: verdict.errorClass, nextAttemptAt: webhookRetryAt(ctx.now, a.attemptNo) });
        } else {
          await updateDelivery(w, d.id, ['delivering'], 'failed', { statusCode: a.statusCode, errorClass: verdict.errorClass });
          const e = await ctx.emit(CommsWebhookFailed, { delivery_id: formatTypedId('whd', d.id), endpoint_id: formatTypedId('whe', endpoint.id), last_status_code: a.statusCode }, { aggregateId: endpoint.id, tenantId: d.labOrgId });
          if (!e.ok) return e;
        }
        return canRetry ? ('retrying' as const) : ('failed' as const);
      });
      if (typeof result !== 'string') return result;
      counts[result] += 1;
      if (result !== 'succeeded') {
        const first = await firstFailureOfStreak(ctx.tx, endpoint.id, endpoint.failureStreak + 1);
        if (shouldDisable(endpoint.failureStreak + 1, p.value['comms.webhook_disable_after_failures'], first ? first.toISOString() : null, ctx.now, verdict.outcome === 'gone')) {
          const r = await disableEndpoint(ctx, endpoint.id, d.labOrgId, verdict.outcome === 'gone' ? 'gone_410' : 'failure_streak');
          if (r.ok) counts.disabled += 1;
        }
      }
    }
    return ok(counts);
  },
});
