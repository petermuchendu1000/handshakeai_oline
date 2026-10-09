/**
 * comms.ApplyProviderStatus (22 §3.2, §4.3; ACL over Resend's email.* webhooks): one stored webhook → one
 * `message_deliveries` row (deduped on the provider event id) and the status move. Hard bounces and complaints add a
 * suppression; bounced/complained/delivered emit their events. Unknown message ids are recorded as no-ops. System.
 */
import { CommsMessageBounced, CommsMessageComplained, CommsMessageDelivered } from '@pantheons/contracts/comms';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { webhookInboxPayload } from '../infra/inbound-repo';
import { insertDelivery, messageByProviderId, setStatus } from '../infra/messages-repo';
import { insertSuppression } from '../infra/settings-repo';
import { isCommsSystem } from './authorize';

const EVENT_MAP: Readonly<Record<string, 'sent' | 'delivered' | 'delivery_delayed' | 'bounced' | 'complained' | 'failed' | 'clicked'>> = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delivery_delayed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.failed': 'failed',
  'email.clicked': 'clicked',
};

export function bounceTypeOf(raw: unknown): 'hard' | 'soft' | 'undetermined' {
  const t = typeof raw === 'string' ? raw.toLowerCase() : '';
  return t === 'permanent' ? 'hard' : t === 'transient' ? 'soft' : 'undetermined';
}

export const ApplyProviderStatus = defineCommand({
  name: 'comms.ApplyProviderStatus',
  input: z.object({ webhookInboxId: z.uuid(), providerEventId: z.string().min(1) }),
  output: z.object({ applied: z.string() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    const row = await webhookInboxPayload(ctx.tx, input.webhookInboxId);
    if (row === null) return ok({ applied: 'missing_inbox_row' });
    const body = (row.payload ?? {}) as { type?: string; created_at?: string; data?: { email_id?: string; bounce?: { type?: string; subType?: string } } };
    const event = EVENT_MAP[body.type ?? ''];
    if (!event) return ok({ applied: 'ignored_type' });
    const providerId = body.data?.email_id;
    if (!providerId) return ok({ applied: 'no_email_id' });
    const m = await messageByProviderId(ctx.tx, providerId);
    if (m === null) return ok({ applied: 'unknown_message' });
    const occurredAt = body.created_at && !Number.isNaN(Date.parse(body.created_at)) ? new Date(body.created_at).toISOString() : ctx.now;
    return ctx.asWriter('comms', async (w) => {
      const bounceType = event === 'bounced' ? bounceTypeOf(body.data?.bounce?.type) : null;
      const inserted = await insertDelivery(w, { messageId: m.id, event, bounceType, provider: 'resend', providerEventId: input.providerEventId, webhookInboxId: input.webhookInboxId, occurredAt, detail: event === 'bounced' ? { sub_type: body.data?.bounce?.subType ?? null } : {} });
      if (!inserted) return ok({ applied: 'duplicate' });
      if (event === 'delivered') {
        if (await setStatus(w, m.id, ['sent'], 'delivered', { delivered: true })) {
          const e = await ctx.emit(CommsMessageDelivered, { message_id: formatTypedId('msg', m.id), channel: 'email', type_key: m.typeKey, delivered_at: occurredAt }, { aggregateId: m.id });
          if (!e.ok) return e;
        }
      } else if (event === 'bounced') {
        await setStatus(w, m.id, ['sent'], 'bounced', {});
        if (bounceType === 'hard' && m.toAddressSha256) await insertSuppression(w, { channel: 'email', addressSha256: m.toAddressSha256, reason: 'hard_bounce', scope: 'all', sourceMessageId: m.id });
        if (m.recipientUserId) {
          const e = await ctx.emit(CommsMessageBounced, { message_id: formatTypedId('msg', m.id), recipient_user_id: m.recipientUserId, bounce_type: bounceType, type_key: m.typeKey, priority_class: m.priorityClass }, { aggregateId: m.id });
          if (!e.ok) return e;
        }
      } else if (event === 'complained') {
        await setStatus(w, m.id, ['sent', 'delivered'], 'complained', {});
        if (m.toAddressSha256) await insertSuppression(w, { channel: 'email', addressSha256: m.toAddressSha256, reason: 'complaint', scope: 'all_non_rights', sourceMessageId: m.id });
        if (m.recipientUserId) {
          const e = await ctx.emit(CommsMessageComplained, { message_id: formatTypedId('msg', m.id), recipient_user_id: m.recipientUserId, type_key: m.typeKey }, { aggregateId: m.id });
          if (!e.ok) return e;
        }
      }
      return ok({ applied: event });
    });
  },
});
