/**
 * comms.PeekDeliveryQueue: read-only step 1 of the provider-calling workflows (deliver_messages, deliver_webhooks,
 * reconcile_provider_status). The jobs door runs a job's command inside one transaction, and a provider call may not
 * run inside one (00 §10), so the door's command only counts the work; the whole flow is `workflows[jobName]`
 * (runDeliverMessages, runDeliverWebhooks, runReconcileProviderStatus), run by the jobs Worker. System only.
 */
import { sqlOf } from '@pantheons/db';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isCommsSystem } from './authorize';

export const PeekDeliveryQueue = defineCommand({
  name: 'comms.PeekDeliveryQueue',
  input: z.object({}),
  output: z.object({ dueEmails: z.number().int(), dueWebhooks: z.number().int(), sentAwaitingStatus: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx) => {
    const rows = await sqlOf(ctx.tx)<{ e: number; w: number; s: number }[]>`
      select (select count(*)::int from comms.messages where status = 'queued' and channel = 'email' and (scheduled_for is null or scheduled_for <= now())) as e,
             (select count(*)::int from comms.webhook_deliveries where status in ('pending', 'retrying') and (next_attempt_at is null or next_attempt_at <= now())) as w,
             (select count(*)::int from comms.messages where status = 'sent' and sent_at < now() - interval '1 hour') as s`;
    const r = rows[0];
    return ok({ dueEmails: r?.e ?? 0, dueWebhooks: r?.w ?? 0, sentAwaitingStatus: r?.s ?? 0 });
  },
});
