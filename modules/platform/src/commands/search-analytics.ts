/**
 * Search indexing and consent-gated analytics (26 §5.1, §4.10, §4.11).
 *
 * `IndexDocument` and `RemoveDocument` are kernel commands owning modules call synchronously inside the command
 * that publishes or retires the source (35 R-026, R-035): Platform subscribes to nothing for indexing.
 *
 * `TrackEvent` always answers "accepted or dropped", never an error: C9 means an unregistered name or a
 * forbidden property is dropped and counted, not rejected noisily.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { decideTrack } from '../domain/analytics';
import { numberParameter } from '../infra/parameters';
import { bufferEvent, eraseAnalyticsSubject, hasConsent, indexDocument, markForwarded, recordConsent, removeDocument, unforwardedEvents } from '../infra/search';
import { errorsOf, pfail } from './_shared';

const SCHEMAS = ['iam', 'profile', 'vetting', 'labs', 'staffing', 'work', 'quality', 'pay', 'standing', 'record', 'ledger', 'delivery', 'comms', 'content', 'support', 'ops', 'platform'] as const;

export const IndexDocument = defineCommand({
  name: 'platform.IndexDocument',
  input: z.object({
    docType: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
    sourceModule: z.enum(SCHEMAS),
    sourceType: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
    sourceId: z.uuid(),
    sourceVersion: z.number().int().min(1).default(1),
    visibility: z.enum(['public', 'practitioner', 'tenant', 'staff']),
    labOrgId: z.uuid().nullable().default(null),
    requiredPermission: z.string().regex(/^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/).nullable().default(null),
    locale: z.string().min(2).max(20).default('en'),
    title: z.string().min(1).max(300),
    bodyText: z.string().max(20_000).default(''),
    urlPath: z.string().regex(/^\//).max(1000),
    fieldIds: z.array(z.uuid()).default([]),
    tags: z.array(z.string().max(60)).default([]),
  }),
  output: z.object({ indexed: z.boolean() }),
  consequential: false,
  errors: errorsOf('searchDocInvalid'),
  authorize: (actor) => isSystem(actor) || actor.kind === 'staff' || actor.kind === 'lab_member' || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    if (input.visibility === 'tenant' && (input.labOrgId === null || input.requiredPermission === null)) {
      return pfail('searchDocInvalid', { reason: 'tenant_document_needs_lab_org_and_permission' });
    }
    if (input.visibility === 'staff' && input.requiredPermission === null) {
      return pfail('searchDocInvalid', { reason: 'staff_document_needs_permission' });
    }
    return ctx.asWriter('platform', async (w) => indexDocument(w, input));
  },
});

export const RemoveDocument = defineCommand({
  name: 'platform.RemoveDocument',
  input: z.object({
    sourceModule: z.enum(SCHEMAS),
    sourceType: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/),
    sourceId: z.uuid(),
    locale: z.string().min(2).max(20).nullable().default(null),
  }),
  output: z.object({ removed: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor) || actor.kind === 'staff' || actor.kind === 'lab_member' || actor.kind === 'practitioner',
  handler: async (ctx, input) => ctx.asWriter('platform', (w) => removeDocument(w, input)),
});

/**
 * RecordAnalyticsConsent (26 §5.1, §4.11 item 1, 35 R-127). The subject is a keyed hash computed by the server,
 * never an email or a raw ID, so this command never sees a person. `expires_at` re-prompts after
 * `content.cookie_consent_months`.
 */
export const RecordAnalyticsConsent = defineCommand({
  name: 'platform.RecordAnalyticsConsent',
  input: z.object({
    subjectSha256: z.string().regex(/^[0-9a-f]{64}$/),
    surface: z.enum(['marketing', 'app', 'labs', 'ops']),
    state: z.enum(['granted', 'denied', 'withdrawn']),
    gpcSignal: z.boolean().default(false),
    policyDocumentVersionId: z.uuid().nullable().default(null),
  }),
  output: z.object({ consentId: z.uuid(), expiresAt: z.string().nullable() }),
  consequential: false,
  // Anyone may record their own choice, including an anonymous visitor on S-17 (§6.2 `analytics_consents__insert__self`).
  authorize: () => true,
  handler: async (ctx, input) => {
    const months = await numberParameter({ getParameter: ctx.getParameter }, 'content.cookie_consent_months', ctx.now);
    const expiresAt = months.ok
      ? (new Date(Date.parse(ctx.now) + months.value * 30 * 86_400_000).toISOString() as unknown as string)
      : null;
    return ctx.asWriter('platform', async (w) => {
      const recorded = await recordConsent(w, {
        subjectSha256: input.subjectSha256,
        surface: input.surface,
        state: input.state,
        gpcSignal: input.gpcSignal,
        policyDocumentVersionId: input.policyDocumentVersionId,
        expiresAt: expiresAt as never,
      });
      if (!recorded.ok) return recorded;
      return ok({ consentId: recorded.value.consentId, expiresAt });
    });
  },
});

/** TrackEvent (26 §5.1, §4.11 item 2). Always succeeds; the outcome says whether the event was kept. */
export const TrackEvent = defineCommand({
  name: 'platform.TrackEvent',
  input: z.object({
    name: z.string().min(5).max(120),
    pageId: z.string().max(20).nullable().default(null),
    surface: z.enum(['marketing', 'app', 'labs', 'ops', 'workspace']),
    distinctSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().default(null),
    properties: z.record(z.string(), z.unknown()).default({}),
  }),
  output: z.object({ outcome: z.enum(['accepted', 'dropped']), reason: z.string().nullable() }),
  consequential: false,
  authorize: () => true,
  handler: async (ctx, input) => {
    const consented = input.distinctSha256 === null ? false : await hasConsent(ctx.tx, input.distinctSha256, input.surface === 'workspace' ? 'app' : input.surface);
    const decision = decideTrack({ name: input.name, properties: input.properties, hasConsent: consented });
    if (decision.outcome === 'dropped') return ok({ outcome: 'dropped' as const, reason: decision.reason });
    return ctx.asWriter('platform', async (w) => {
      const buffered = await bufferEvent(w, {
        name: input.name,
        pageId: input.pageId,
        surface: input.surface,
        // An aggregate-only event carries no person downstream (C9, §4.11 item 3).
        distinctSha256: decision.aggregateOnly ? null : input.distinctSha256,
        isAggregateOnly: decision.aggregateOnly,
        properties: decision.properties,
      });
      if (!buffered.ok) return buffered;
      return ok({ outcome: 'accepted' as const, reason: null });
    });
  },
});

/**
 * ForwardAnalytics (26 §5.1, §4.11 item 4). The PostHog call itself belongs to a flow, not a command (00 §10),
 * so this command claims a batch and marks it forwarded; the composition root's flow does the HTTP call between
 * the two. With no sink configured it returns the batch and marks nothing, so no event is lost.
 */
export const ForwardAnalytics = defineCommand({
  name: 'platform.ForwardAnalytics',
  input: z.object({ markForwardedIds: z.array(z.uuid()).default([]), claimBatch: z.boolean().default(true) }),
  output: z.object({
    batch: z.array(z.object({
      eventId: z.uuid(),
      name: z.string(),
      pageId: z.string().nullable(),
      surface: z.string(),
      distinctSha256: z.string().nullable(),
      isAggregateOnly: z.boolean(),
      properties: z.record(z.string(), z.unknown()),
      occurredAt: z.string(),
    })),
    markedCount: z.number().int(),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.forward_analytics'),
  handler: async (ctx, input) => {
    const markedCount = input.markForwardedIds.length === 0 ? 0 : await ctx.asWriter('platform', (w) => markForwarded(w, input.markForwardedIds));
    const size = await numberParameter({ getParameter: ctx.getParameter }, 'platform.analytics_forward_batch_size', ctx.now);
    const batch = input.claimBatch ? await unforwardedEvents(ctx.tx, size.ok ? size.value : 200) : [];
    return ok({ batch, markedCount });
  },
});

/**
 * EraseAnalyticsSubject (26 §5.4, §4.11 item 5). On `iam.account_deletion.completed`: the PostHog person
 * deletion is the flow's job; the rows here are erased and a receipt is written.
 */
export const EraseAnalyticsSubject = defineCommand({
  name: 'platform.EraseAnalyticsSubject',
  input: z.object({ subjectSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ consentsErased: z.number().int(), eventsErased: z.number().int(), receiptRef: z.string().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const erased = await eraseAnalyticsSubject(ctx.tx, input.subjectSha256);
    const receipt = await ctx.asWriter('platform', async (w) => {
      const { sql } = await import('../infra/db');
      const rows = await sql(w)<{ ref: string }[]>`
        select r.ref from platform.deletion_receipts r
         where r.id = platform.record_deletion_receipt('account_deletion', 'platform',
           platform.scope_digest(array[]::uuid[]), 'executed', now(), 'analytics_consent', null, null,
           null, null, null, ${erased.consents + erased.events}::bigint, 0::bigint, 0::bigint, null, false, true)`;
      return rows[0]?.ref ?? null;
    });
    await ctx.recordAudit({
      action: 'delete',
      objectType: 'analytics_subject',
      objectId: null,
      details: { consents_erased: erased.consents, events_erased: erased.events },
    });
    return ok({ consentsErased: erased.consents, eventsErased: erased.events, receiptRef: receipt });
  },
});

/** The §5.4 handler for Platform's own config and flag events: a KV version stamp (26 §4.8 item 5). */
export const BumpConfigStamp = defineCommand({
  name: 'platform.BumpConfigStamp',
  input: z.object({ kind: z.enum(['config_parameter', 'feature_flag']), key: z.string().min(3).max(120), versionNo: z.number().int().min(1) }),
  output: z.object({ stamp: z.string() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  // The stamp lives in Cloudflare KV, which a command may not call (00 §10). The command returns the stamp the
  // consumer's flow writes; the 30 s parameter cache bounds staleness until the stamp is wired (§4.8 item 5).
  handler: async (ctx, input) => ok({ stamp: `${input.kind}:${input.key}:${input.versionNo}:${ctx.now}` }),
});
