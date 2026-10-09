/**
 * comms.RegisterWebhookEndpoint (22 §3.4; L-17): https, public host, a catalogue event type, at most
 * `comms.webhook_endpoints_per_lab` endpoints. The flow generated and envelope-encrypted the signing secret (ADR-0017)
 * and shows it once; only the ciphertext reaches the database (COM-9). Audit mirrored to the tenant (L-19).
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { base64ToBytes } from '../domain/crypto';
import { WEBHOOK_EVENT_TYPES, webhookUrlAllowed } from '../domain/webhooks';
import { readNumber } from '../infra/parameters';
import { countEndpoints, insertEndpoint } from '../infra/webhooks-repo';
import { isLabMember } from './authorize';
import { mayConfigure } from './webhook-auth';

export const RegisterWebhookEndpoint = defineCommand({
  name: 'comms.RegisterWebhookEndpoint',
  input: z.object({
    endpointId: z.uuid(),
    url: z.string().max(2048),
    description: z.string().max(200).nullable().default(null),
    eventTypes: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1),
    projectIds: z.array(z.uuid()).default([]),
    secretCiphertextB64: z.string().min(16),
    secretKeyId: z.string().regex(/^kek_secrets_v[0-9]+$/),
  }),
  output: z.object({ endpointId: z.uuid(), status: z.literal('pending_verification') }),
  consequential: false,
  errors: [COMMS_ERRORS.urlNotAllowed.code, COMMS_ERRORS.endpointLimit.code],
  authorize: isLabMember,
  handler: async (ctx, input) => {
    const labOrgId = ctx.actor.labOrgId as string;
    if (!(await mayConfigure(ctx.tx, ctx.actor, labOrgId))) return fail({ code: 'COMMS.FORBIDDEN', category: 'forbidden' });
    if (!webhookUrlAllowed(input.url)) return fail(COMMS_ERRORS.urlNotAllowed);
    const limit = await readNumber(ctx, 'comms.webhook_endpoints_per_lab');
    if (!limit.ok) return limit;
    if ((await countEndpoints(ctx.tx, labOrgId)) >= limit.value) return fail(COMMS_ERRORS.endpointLimit);
    return ctx.asWriter('comms', async (w) => {
      await insertEndpoint(w, { id: input.endpointId, labOrgId, url: input.url, description: input.description, eventTypes: [...new Set(input.eventTypes)], projectIds: input.projectIds, secretCiphertext: base64ToBytes(input.secretCiphertextB64), secretKeyId: input.secretKeyId });
      await ctx.recordAudit({ action: 'create', objectType: 'webhook_endpoint', objectId: input.endpointId, labOrgId, clientVisibility: 'visible', details: { host: new URL(input.url).hostname, events: input.eventTypes.join(',') } });
      return ok({ endpointId: input.endpointId, status: 'pending_verification' as const });
    });
  },
});
