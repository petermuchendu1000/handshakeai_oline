/**
 * comms.GetWebhookSigningMaterial (internal to 22's delivery and verify flows, §4.6): the envelope-encrypted secrets
 * of one endpoint, read as writer_comms (the only role with the column grant, COM-9). The flow unwraps them with the
 * KEK outside the transaction; plaintext never reaches the database or a log.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { bytesToBase64 } from '../domain/crypto';
import { COMMS_ERRORS } from '../domain/errors';
import { endpointById, endpointSecrets } from '../infra/webhooks-repo';
import { isWebhookActor } from './webhook-auth';
import { mayConfigure } from './webhook-auth';

export const GetWebhookSigningMaterial = defineCommand({
  name: 'comms.GetWebhookSigningMaterial',
  input: z.object({ endpointId: z.uuid() }),
  output: z.object({ endpointId: z.uuid(), url: z.string(), labOrgId: z.uuid(), status: z.string(), current: z.string(), keyId: z.string(), previous: z.string().nullable(), previousExpiresAt: z.string().nullable() }),
  consequential: false,
  authorize: isWebhookActor,
  handler: async (ctx, input) => {
    const e = await endpointById(ctx.tx, input.endpointId);
    if (e === null) return fail(COMMS_ERRORS.notFound);
    if (!(await mayConfigure(ctx.tx, ctx.actor, e.labOrgId))) return fail(COMMS_ERRORS.notFound);
    const s = await ctx.asWriter('comms', (w) => endpointSecrets(w, e.id));
    if (s === null) return fail(COMMS_ERRORS.notFound);
    return ok({ endpointId: e.id, url: e.url, labOrgId: e.labOrgId, status: e.status, current: bytesToBase64(s.current), keyId: s.keyId, previous: s.previous ? bytesToBase64(s.previous) : null, previousExpiresAt: s.previousExpiresAt ? s.previousExpiresAt.toISOString() : null });
  },
});
