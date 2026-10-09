/**
 * comms.ReconcileProviderStatus (job `comms.reconcile_provider_status`, 22 §4.3): emails `sent` for more than 24 h
 * without a final provider event. Called twice by the flow: without results it lists candidates; with the provider's
 * `last_event` per message it records `delivered` or `bounced` as a reconciliation delivery event.
 */
import { CommsMessageDelivered } from '@pantheons/contracts/comms';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { insertDelivery, setStatus, staleSentMessages } from '../infra/messages-repo';
import { isCommsSystem } from './authorize';

export const RECONCILE_JOB = 'comms.reconcile_provider_status';

export const ReconcileProviderStatus = defineCommand({
  name: 'comms.ReconcileProviderStatus',
  input: z.object({ results: z.array(z.object({ messageId: z.uuid(), lastEvent: z.string().nullable() })).optional(), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ candidates: z.array(z.object({ messageId: z.uuid(), providerMessageId: z.string() })), updated: z.number().int(), unknown: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, RECONCILE_JOB),
  handler: async (ctx, input) => {
    if (!input.results) {
      const stale = await staleSentMessages(ctx.tx, new Date(Date.parse(ctx.now) - 24 * 3600_000).toISOString(), input.limit);
      return ok({ candidates: stale.map((s) => ({ messageId: s.id, providerMessageId: s.providerMessageId })), updated: 0, unknown: 0 });
    }
    let updated = 0;
    let unknown = 0;
    await ctx.asWriter('comms', async (w) => {
      for (const r of input.results ?? []) {
        if (r.lastEvent === 'delivered') {
          if (await setStatus(w, r.messageId, ['sent'], 'delivered', { delivered: true })) {
            await insertDelivery(w, { messageId: r.messageId, event: 'delivered', provider: 'resend', occurredAt: ctx.now, detail: { reconciled: true } });
            await ctx.emit(CommsMessageDelivered, { message_id: formatTypedId('msg', r.messageId), channel: 'email', type_key: 'reconciled', delivered_at: ctx.now }, { aggregateId: r.messageId });
            updated += 1;
          }
        } else if (r.lastEvent === 'bounced') {
          if (await setStatus(w, r.messageId, ['sent'], 'bounced', {})) {
            await insertDelivery(w, { messageId: r.messageId, event: 'bounced', bounceType: 'undetermined', provider: 'resend', occurredAt: ctx.now, detail: { reconciled: true } });
            updated += 1;
          }
        } else {
          unknown += 1;
        }
      }
    });
    return ok({ candidates: [], updated, unknown });
  },
});
