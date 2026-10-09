/** L-17 webhook queries (22 §5.2): ListWebhookEndpoints, ListWebhookDeliveries, GetWebhookCatalogue. */
import { GetWebhookCatalogue, ListWebhookDeliveries, ListWebhookEndpoints } from '@pantheons/contracts/comms';
import { defineQuery, ok } from '@pantheons/kernel';
import { WEBHOOK_API_VERSION, WEBHOOK_CATALOGUE } from '../domain/webhooks';
import { deliveriesOfLab, endpointsOfLab } from '../infra/webhooks-repo';

const reader = (actor: { kind: string; labOrgId?: string }, labOrgId: string) => (actor.kind === 'lab_member' && actor.labOrgId === labOrgId) || actor.kind === 'staff' || actor.kind === 'system';

export const listWebhookEndpointsQuery = defineQuery(ListWebhookEndpoints, {
  authorize: (actor, input) => reader(actor, input.labOrgId),
  handler: async (ctx, input) => {
    // RLS: webhook_endpoints__select__tenant (webhooks:read) or __select__staff (tenant grant).
    const rows = await endpointsOfLab(ctx.tx, input.labOrgId);
    return ok(rows.map((e) => ({ id: e.id, url: e.url, description: e.description, eventTypes: e.eventTypes, projectIds: e.projectIds, apiVersion: e.apiVersion, secretVersion: e.secretVersion, status: e.status, disabledReason: e.disabledReason, failureStreak: e.failureStreak, verifiedAt: e.verifiedAt ? new Date(e.verifiedAt).toISOString() : null, createdAt: new Date(e.createdAt).toISOString(), lastDeliveryAt: e.lastDeliveryAt ? new Date(e.lastDeliveryAt).toISOString() : null, lastStatusCode: e.lastStatusCode })));
  },
});

export const listWebhookDeliveriesQuery = defineQuery(ListWebhookDeliveries, {
  authorize: (actor, input) => reader(actor, input.labOrgId),
  handler: async (ctx, input) => {
    const rows = await deliveriesOfLab(ctx.tx, input.labOrgId, input.limit);
    return ok(rows.map((d) => ({ id: d.id, endpointId: d.endpointId, endpointUrl: d.endpointUrl, eventType: d.eventType, status: d.status, attemptCount: d.attemptCount, lastStatusCode: d.lastStatusCode, lastErrorClass: d.lastErrorClass, nextAttemptAt: d.nextAttemptAt ? d.nextAttemptAt.toISOString() : null, createdAt: d.createdAt.toISOString(), replayable: d.status === 'failed' })));
  },
});

export const getWebhookCatalogueQuery = defineQuery(GetWebhookCatalogue, {
  handler: async () => ok({ apiVersion: WEBHOOK_API_VERSION, signatureScheme: 'Standard Webhooks v1 (HMAC-SHA256 over "<webhook-id>.<webhook-timestamp>.<body>")', events: WEBHOOK_CATALOGUE.map((e) => ({ eventType: e.eventType, sourceEvents: [...e.sourceEvents], payloadFields: [...e.payloadFields], version: e.version })) }),
});
