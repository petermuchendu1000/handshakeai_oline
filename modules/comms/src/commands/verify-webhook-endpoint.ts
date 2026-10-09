/**
 * comms.VerifyWebhookEndpoint (22 §3.4 pending_verification → active): the flow sent the signed `ping` and passes its
 * result; a 2xx within the timeout activates the endpoint, anything else fails with COMMS.VERIFY_FAILED.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { endpointById, setEndpointStatus } from '../infra/webhooks-repo';
import { isLabMember } from './authorize';
import { mayConfigure } from './webhook-auth';

export const VerifyWebhookEndpoint = defineCommand({
  name: 'comms.VerifyWebhookEndpoint',
  input: z.object({ endpointId: z.uuid(), ping: z.object({ statusCode: z.number().int().nullable(), durationMs: z.number().int().nonnegative(), errorClass: z.string().nullable() }) }),
  output: z.object({ endpointId: z.uuid(), status: z.literal('active') }),
  consequential: false,
  errors: [COMMS_ERRORS.verifyFailed.code],
  authorize: isLabMember,
  handler: async (ctx, input) => {
    const e = await endpointById(ctx.tx, input.endpointId);
    if (e === null || !(await mayConfigure(ctx.tx, ctx.actor, e.labOrgId))) return fail(COMMS_ERRORS.notFound);
    const code = input.ping.statusCode;
    if (code === null || code < 200 || code >= 300) return fail({ ...COMMS_ERRORS.verifyFailed, details: { statusCode: code, errorClass: input.ping.errorClass } });
    return ctx.asWriter('comms', async (w) => {
      if (!(await setEndpointStatus(w, e.id, ['pending_verification'], 'active', null))) return fail(COMMS_ERRORS.invalidState);
      await ctx.recordAudit({ action: 'edit', objectType: 'webhook_endpoint', objectId: e.id, labOrgId: e.labOrgId, clientVisibility: 'visible', details: { verified: true } });
      return ok({ endpointId: e.id, status: 'active' as const });
    });
  },
});
