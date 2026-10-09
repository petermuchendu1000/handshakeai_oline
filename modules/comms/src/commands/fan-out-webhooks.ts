/**
 * comms.FanOutWebhooks (22 §4.6, §5.4 last row): a catalogue source event becomes one pending delivery per active,
 * subscribed endpoint of the tenant in project scope. The payload is the pseudonymous projection (COM-8); signed
 * download URLs are minted at send time and never stored. System only (`comms.webhook_fanout`).
 */
import { defineCommand, ok, uuidV7FromParts, webCryptoRandom } from '@pantheons/kernel';
import { z } from 'zod';
import { sha256Hex, canonicalJson } from '../domain/render';
import { projectWebhookPayload, webhookTypeFor } from '../domain/webhooks';
import { insertDelivery, subscribedEndpoints } from '../infra/webhooks-repo';
import { isCommsSystem } from './authorize';
import { catalogueEventSchema } from './notify';

export const FanOutWebhooks = defineCommand({
  name: 'comms.FanOutWebhooks',
  input: z.object({ event: catalogueEventSchema }),
  output: z.object({ deliveries: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, { event }) => {
    const type = webhookTypeFor(event.type);
    const labOrgId = event.tenantId ?? (typeof event.payload['lab_org_id'] === 'string' ? (event.payload['lab_org_id'] as string) : null);
    if (type === null || labOrgId === null) return ok({ deliveries: 0 });
    const projectId = typeof event.payload['project_id'] === 'string' ? (event.payload['project_id'] as string) : null;
    const endpoints = await subscribedEndpoints(ctx.tx, labOrgId, type, projectId);
    const payload = projectWebhookPayload(type, { type: event.type, aggregateId: event.aggregate.id, payload: event.payload });
    const payloadSha256 = await sha256Hex(canonicalJson(payload));
    let created = 0;
    await ctx.asWriter('comms', async (w) => {
      for (const e of endpoints) {
        const id = uuidV7FromParts(Date.parse(ctx.now), webCryptoRandom.bytes(10));
        if (await insertDelivery(w, { id, labOrgId, endpointId: e.id, eventId: event.id, eventType: type, payload, payloadSha256 })) created += 1;
      }
    });
    return ok({ deliveries: created });
  },
});
