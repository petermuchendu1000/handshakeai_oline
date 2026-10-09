/**
 * comms.DeliverWebhook (22 §3.5 pending/retrying → delivering, §4.6): the transaction before the outbound POSTs. Claims
 * due deliveries of active endpoints and returns them with each endpoint's encrypted signing material; the flow signs
 * and sends outside any transaction and records results with comms.RecordWebhookAttempts. System only.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { bytesToBase64 } from '../domain/crypto';
import { deliveryById, dueDeliveries, endpointSecrets, updateDelivery, type DeliveryRow } from '../infra/webhooks-repo';
import { isCommsSystem } from './authorize';

export const DELIVER_WEBHOOKS_JOB = 'comms.deliver_webhooks';

export const DeliverWebhook = defineCommand({
  name: 'comms.DeliverWebhook',
  input: z.object({ deliveryIds: z.array(z.uuid()).max(100).optional(), batchSize: z.number().int().min(1).max(100).default(25) }),
  output: z.object({
    claimed: z.array(
      z.object({
        deliveryId: z.uuid(),
        labOrgId: z.uuid(),
        endpointId: z.uuid(),
        url: z.string(),
        eventType: z.string(),
        payload: z.record(z.string(), z.unknown()),
        attemptNo: z.number().int(),
        createdAt: z.string(),
        secret: z.object({ current: z.string(), keyId: z.string(), previous: z.string().nullable(), previousExpiresAt: z.string().nullable() }),
      }),
    ),
  }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('comms', async (w) => {
      let rows: DeliveryRow[];
      if (input.deliveryIds && input.deliveryIds.length > 0) {
        rows = (await Promise.all(input.deliveryIds.map((id) => deliveryById(w, id)))).filter((d): d is DeliveryRow => d !== null && (d.status === 'pending' || d.status === 'retrying') && d.endpointStatus === 'active');
      } else {
        rows = await dueDeliveries(w, input.batchSize);
      }
      const claimed = [];
      for (const d of rows) {
        if (!(await updateDelivery(w, d.id, ['pending', 'retrying'], 'delivering', { attemptDelta: 1 }))) continue;
        const s = await endpointSecrets(w, d.endpointId);
        if (s === null) continue;
        claimed.push({
          deliveryId: d.id, labOrgId: d.labOrgId, endpointId: d.endpointId, url: d.endpointUrl, eventType: d.eventType, payload: d.payload, attemptNo: d.attemptCount + 1, createdAt: d.createdAt.toISOString(),
          secret: { current: bytesToBase64(s.current), keyId: s.keyId, previous: s.previous ? bytesToBase64(s.previous) : null, previousExpiresAt: s.previousExpiresAt ? s.previousExpiresAt.toISOString() : null },
        });
      }
      return ok({ claimed });
    }),
});
