/**
 * comms.ReceiveProviderWebhook: the inbox step of 26's ReceiveWebhook for Resend (26 §4.x item 1, 22 §4.3): after the
 * route verified the Svix signature, store the verified payload once (deduped on the Svix message id). Processing
 * (ApplyProviderStatus, ReceiveInboundEmail) runs from the stored row. System only.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { insertWebhookInbox } from '../infra/inbound-repo';
import { isCommsSystem } from './authorize';

export const ReceiveProviderWebhook = defineCommand({
  name: 'comms.ReceiveProviderWebhook',
  input: z.object({
    endpoint: z.enum(['/api/webhooks/resend', '/api/webhooks/resend/inbound']),
    providerEventId: z.string().min(1).max(200),
    providerEventType: z.string().max(100).nullable(),
    rawBodySha256: z.string().regex(/^[0-9a-f]{64}$/),
    payload: z.record(z.string(), z.unknown()),
  }),
  output: z.object({ webhookInboxId: z.uuid(), duplicate: z.boolean() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    const row = await ctx.asWriter('comms', (w) =>
      insertWebhookInbox(w, { endpoint: input.endpoint, providerEventId: input.providerEventId, providerEventType: input.providerEventType, rawBodySha256: input.rawBodySha256, payload: input.payload, headers: {} }),
    );
    return ok({ webhookInboxId: row.id, duplicate: row.duplicate });
  },
});
