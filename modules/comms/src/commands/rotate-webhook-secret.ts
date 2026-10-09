/** comms.RotateWebhookSecret (22 §3.4): the new secret is shown once; the previous one signs too for the overlap. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { base64ToBytes } from '../domain/crypto';
import { COMMS_ERRORS } from '../domain/errors';
import { readNumber } from '../infra/parameters';
import { endpointById, rotateSecret } from '../infra/webhooks-repo';
import { isLabMember } from './authorize';
import { mayConfigure } from './webhook-auth';

export const RotateWebhookSecret = defineCommand({
  name: 'comms.RotateWebhookSecret',
  input: z.object({ endpointId: z.uuid(), secretCiphertextB64: z.string().min(16), secretKeyId: z.string().regex(/^kek_secrets_v[0-9]+$/) }),
  output: z.object({ endpointId: z.uuid() }),
  consequential: false,
  authorize: isLabMember,
  handler: async (ctx, input) => {
    const e = await endpointById(ctx.tx, input.endpointId);
    if (e === null || !(await mayConfigure(ctx.tx, ctx.actor, e.labOrgId))) return fail(COMMS_ERRORS.notFound);
    const overlap = await readNumber(ctx, 'comms.webhook_secret_overlap_hours');
    if (!overlap.ok) return overlap;
    return ctx.asWriter('comms', async (w) => {
      if (!(await rotateSecret(w, e.id, base64ToBytes(input.secretCiphertextB64), input.secretKeyId, overlap.value))) return fail(COMMS_ERRORS.invalidState);
      await ctx.recordAudit({ action: 'edit', objectType: 'webhook_endpoint', objectId: e.id, labOrgId: e.labOrgId, clientVisibility: 'visible', details: { secret_rotated: true } });
      return ok({ endpointId: e.id });
    });
  },
});
