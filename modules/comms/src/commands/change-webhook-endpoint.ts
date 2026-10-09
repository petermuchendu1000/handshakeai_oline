/**
 * comms.DisableWebhookEndpoint, comms.EnableWebhookEndpoint, comms.RevokeWebhookEndpoint (22 §3.4). Disabling or
 * revoking cancels pending deliveries and emits comms.webhook_endpoint.disabled (24 opens a lab ticket, 35 R-056);
 * enabling returns the endpoint to pending verification; revoking overwrites the secret ciphertext. Tenant audit.
 */
import { CommsWebhookEndpointDisabled } from '@pantheons/contracts/comms';
import { defineCommand, fail, formatTypedId, ok, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { cancelPendingDeliveries, endpointById, setEndpointStatus } from '../infra/webhooks-repo';
import { isWebhookActor, mayConfigure } from './webhook-auth';

async function disableEndpoint(ctx: CommandContext, endpointId: string, labOrgId: string, reason: 'failure_streak' | 'lab_request' | 'gone_410' | 'security') {
  return ctx.asWriter('comms', async (w) => {
    if (!(await setEndpointStatus(w, endpointId, ['active'], 'disabled', reason))) return fail(COMMS_ERRORS.invalidState);
    await cancelPendingDeliveries(w, endpointId);
    const e = await ctx.emit(CommsWebhookEndpointDisabled, { endpoint_id: formatTypedId('whe', endpointId), reason }, { aggregateId: endpointId, tenantId: labOrgId });
    if (!e.ok) return e;
    await ctx.recordAudit({ action: 'edit', objectType: 'webhook_endpoint', objectId: endpointId, labOrgId, clientVisibility: 'visible', details: { disabled: reason } });
    return ok({ endpointId, status: 'disabled' as const });
  });
}

export const DisableWebhookEndpoint = defineCommand({
  name: 'comms.DisableWebhookEndpoint',
  input: z.object({ endpointId: z.uuid(), reason: z.enum(['lab_request', 'security', 'failure_streak', 'gone_410']).default('lab_request') }),
  output: z.object({ endpointId: z.uuid(), status: z.literal('disabled') }),
  consequential: false,
  authorize: isWebhookActor,
  handler: async (ctx, input) => {
    const e = await endpointById(ctx.tx, input.endpointId);
    if (e === null || !(await mayConfigure(ctx.tx, ctx.actor, e.labOrgId, true))) return fail(COMMS_ERRORS.notFound);
    const reason = ctx.actor.kind === 'staff' ? 'security' : ctx.actor.kind === 'system' ? input.reason : 'lab_request';
    return disableEndpoint(ctx, e.id, e.labOrgId, reason);
  },
});

export const EnableWebhookEndpoint = defineCommand({
  name: 'comms.EnableWebhookEndpoint',
  input: z.object({ endpointId: z.uuid() }),
  output: z.object({ endpointId: z.uuid(), status: z.literal('pending_verification') }),
  consequential: false,
  authorize: (actor) => actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const e = await endpointById(ctx.tx, input.endpointId);
    if (e === null || !(await mayConfigure(ctx.tx, ctx.actor, e.labOrgId))) return fail(COMMS_ERRORS.notFound);
    return ctx.asWriter('comms', async (w) => {
      if (!(await setEndpointStatus(w, e.id, ['disabled'], 'pending_verification', null))) return fail(COMMS_ERRORS.invalidState);
      await ctx.recordAudit({ action: 'edit', objectType: 'webhook_endpoint', objectId: e.id, labOrgId: e.labOrgId, clientVisibility: 'visible', details: { enabled: true } });
      return ok({ endpointId: e.id, status: 'pending_verification' as const });
    });
  },
});

export const RevokeWebhookEndpoint = defineCommand({
  name: 'comms.RevokeWebhookEndpoint',
  input: z.object({ endpointId: z.uuid() }),
  output: z.object({ endpointId: z.uuid(), status: z.literal('revoked') }),
  consequential: false,
  authorize: isWebhookActor,
  handler: async (ctx, input) => {
    const e = await endpointById(ctx.tx, input.endpointId);
    if (e === null || !(await mayConfigure(ctx.tx, ctx.actor, e.labOrgId, true))) return fail(COMMS_ERRORS.notFound);
    return ctx.asWriter('comms', async (w) => {
      await cancelPendingDeliveries(w, e.id);
      if (!(await setEndpointStatus(w, e.id, ['pending_verification', 'active', 'disabled'], 'revoked', null))) return fail(COMMS_ERRORS.invalidState);
      await ctx.recordAudit({ action: 'delete', objectType: 'webhook_endpoint', objectId: e.id, labOrgId: e.labOrgId, clientVisibility: 'visible', details: { revoked: true } });
      return ok({ endpointId: e.id, status: 'revoked' as const });
    });
  },
});

export { disableEndpoint };
