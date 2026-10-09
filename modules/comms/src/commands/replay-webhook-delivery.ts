/** comms.ReplayWebhookDelivery (22 §3.5 failed → pending): same `webhook-id`, so receivers dedupe; ≤ 90 days old. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { deliveryById, updateDelivery } from '../infra/webhooks-repo';
import { mayConfigure } from './webhook-auth';

export const ReplayWebhookDelivery = defineCommand({
  name: 'comms.ReplayWebhookDelivery',
  input: z.object({ deliveryId: z.uuid() }),
  output: z.object({ deliveryId: z.uuid() }),
  consequential: false,
  errors: [COMMS_ERRORS.replayTooOld.code, COMMS_ERRORS.invalidState.code],
  authorize: (actor) => actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const d = await deliveryById(ctx.tx, input.deliveryId);
    if (d === null || !(await mayConfigure(ctx.tx, ctx.actor, d.labOrgId))) return fail(COMMS_ERRORS.notFound);
    if (d.status !== 'failed') return fail(COMMS_ERRORS.invalidState);
    if (Date.parse(ctx.now) - d.createdAt.getTime() > 90 * 86400_000) return fail(COMMS_ERRORS.replayTooOld);
    return ctx.asWriter('comms', async (w) => {
      if (!(await updateDelivery(w, d.id, ['failed'], 'pending', {}))) return fail(COMMS_ERRORS.invalidState);
      await ctx.recordAudit({ action: 'edit', objectType: 'webhook_delivery', objectId: d.id, labOrgId: d.labOrgId, clientVisibility: 'visible', details: { replayed: true } });
      return ok({ deliveryId: d.id });
    });
  },
});
