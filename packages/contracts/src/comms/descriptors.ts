/**
 * Typed query descriptors for module 22 (33 §2.4 step 1), hand-written beside the generated names.
 *
 * `comms.RenderAuthEmail` (22 §5.2, 35 R-165): IAM's Send Email Hook calls it through the query registry, never by
 * importing 22; 22 registers the implementation (`defineQuery(RenderAuthEmail, …)`). The shape follows the 22 §5.2
 * row: subject, text and HTML with the token placed, `template_version_id`, token-redacted `body_sha256`, p0
 * capacity state. Until 22 registers it, callers get `<MODULE>.QUERY_NOT_REGISTERED` and IAM falls back to its
 * compiled-in template.
 */
import { queryDescriptor, timeZoneOrUtcSchema } from '@pantheons/kernel';
import { z } from 'zod';

/**
 * A time zone in a query **output** coerces to UTC rather than refusing (`timeZoneOrUtcSchema`), the opposite of
 * the rule a chosen input gets. See ADR-0037. `executeQuery` returns `output.data`, so the coercion is what the
 * reader is handed and no renderer can be passed a zone `Intl.DateTimeFormat` throws on; a refusal would instead
 * fail the whole query for a reader that did not write the row and cannot fix it, over one stored string that
 * only decides how a date reads. The owning module refuses a bad zone at the write.
 */
const timeZone = timeZoneOrUtcSchema;

export const RenderAuthEmail = queryDescriptor({
  name: 'comms.RenderAuthEmail',
  input: z.object({
    actionType: z.enum(['magic_link', 'otp', 'email_change', 'reauthentication']),
    locale: z.string().default('en'),
    code: z.string(),
    link: z.string().url(),
  }),
  output: z.object({
    subject: z.string(),
    text: z.string(),
    html: z.string(),
    templateVersionId: z.uuid(),
    bodySha256: z.string().regex(/^[0-9a-f]{64}$/),
    capacity: z.enum(['ok', 'reserve_only', 'exhausted']),
  }),
});

// ---- Module 22 queries (22 §5.2) --------------------------------------------------------------------------------

const uuid = z.uuid();
const channel = z.enum(['in_app', 'email', 'sms', 'push']);
const inAppGroup = z.enum(['action_needed', 'pay', 'standing', 'engagements', 'other']);
const host = z.enum(['app', 'labs', 'ops']);
const iso = z.string();

/**
 * The contract every facts query (`notification_types.facts_query`) and condition query of the catalogue answers when
 * 22 calls it (22 §4.1 step 3, §3.6): input is the triggering event (or the scheduled subject), output the variables
 * the template's facts spec names. For `requester` types the facts query also names the recipient (a visitor's
 * address is read there, never carried in the event). Owning modules implement their facts queries to this shape.
 */
export const factsQueryInputSchema = z.object({
  purpose: z.enum(['facts', 'condition', 'recipients']),
  typeKey: z.string(),
  event: z
    .object({
      id: uuid,
      type: z.string(),
      occurredAt: iso,
      aggregate: z.object({ type: z.string(), id: z.string() }),
      tenantId: z.string().nullable(),
      subjectPractitionerId: z.string().nullable(),
      payload: z.record(z.string(), z.unknown()),
    })
    .nullable(),
  subject: z.object({ type: z.string(), id: uuid }).nullable(),
  recipientUserId: uuid.nullable(),
});
export type FactsQueryInput = z.infer<typeof factsQueryInputSchema>;

export const factValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.object({ amountMinor: z.union([z.string(), z.number()]).optional(), amount_minor: z.union([z.string(), z.number()]).optional(), currency: z.string() }),
]);

export const factsQueryOutputSchema = z.object({
  facts: z.record(z.string(), factValueSchema),
  /** Condition queries: false cancels the send (COM-15). */
  stillRelevant: z.boolean().optional(),
  asOf: iso.optional(),
  /** `requester` and `recipient_query:` types. */
  recipients: z
    .array(
      z.object({
        userId: uuid.nullable(),
        kind: z.enum(['practitioner', 'lab_member', 'staff', 'visitor']),
        email: z.string().nullable().optional(),
        /** Keyed hash of `email` (10's hash, R-070), for suppressions and reply routes. */
        emailSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional(),
        practitionerId: uuid.nullable().optional(),
        labOrgId: uuid.nullable().optional(),
        locale: z.string().optional(),
        timeZone: timeZone.optional(),
      }),
    )
    .optional(),
  subject: z.object({ type: z.string(), id: uuid }).optional(),
  /** Support ticket replies: the ticket a reply route threads into (22 §2.2 `reply_routes`). */
  replyTarget: z.object({ ticketId: uuid }).optional(),
});
export type FactsQueryOutput = z.infer<typeof factsQueryOutputSchema>;

/** `ListNotifications` (E-55, the bell): items of the current host, pinned action items first, and counts. */
export const ListNotifications = queryDescriptor({
  name: 'comms.ListNotifications',
  input: z.object({ host, group: inAppGroup.optional(), limit: z.number().int().min(1).max(200).default(100) }),
  output: z.object({
    items: z.array(
      z.object({
        id: uuid,
        messageRef: z.string(),
        typeKey: z.string(),
        group: inAppGroup,
        title: z.string(),
        summary: z.string().nullable(),
        targetRoute: z.string(),
        tone: z.enum(['standing', 'notice', 'review', 'restricted', 'neutral']),
        status: z.enum(['unread', 'read', 'resolved', 'withdrawn']),
        withdrawnReason: z.string().nullable(),
        isActionNeeded: z.boolean(),
        createdAt: iso,
      }),
    ),
    counts: z.object({ unread: z.number().int(), actionNeeded: z.number().int(), byGroup: z.record(z.string(), z.number().int()) }),
  }),
});

const cell = z.object({
  channel,
  isEnabled: z.boolean(),
  isLocked: z.boolean(),
  isAvailable: z.boolean(),
  unavailableReason: z.enum(['phone_not_verified', 'not_offered', 'v1_not_live']).nullable(),
  digest: z.enum(['off', 'daily', 'weekly']),
});

/** `GetNotificationPreferences` (E-48, L-27): the category × channel matrix with locked cells. */
export const GetNotificationPreferences = queryDescriptor({
  name: 'comms.GetNotificationPreferences',
  input: z.object({ audience: z.enum(['practitioner', 'lab_member', 'staff']), projectId: uuid.nullable().optional() }),
  output: z.object({
    categories: z.array(z.object({ category: z.string(), digestible: z.boolean(), hasLockedChannels: z.boolean(), cells: z.array(cell) })),
    quietHours: z.object({ isEnabled: z.boolean(), startLocal: z.string(), endLocal: z.string(), timeZone }),
    channelsVerified: z.object({ email: z.boolean(), sms: z.boolean(), push: z.boolean() }),
  }),
});

/** `GetDeliverabilityStatus` (E-47 banner, E-53 context). */
export const GetDeliverabilityStatus = queryDescriptor({
  name: 'comms.GetDeliverabilityStatus',
  input: z.object({ userId: uuid.optional() }),
  output: z.object({
    emailReachable: z.boolean(),
    lastProblem: z.object({ channel: z.string(), event: z.string(), occurredAt: iso }).nullable(),
    suppressedMessagesLast30Days: z.number().int(),
  }),
});

/** `ListTemplates` (A-30 list). */
export const ListTemplates = queryDescriptor({
  name: 'comms.ListTemplates',
  input: z.object({ filter: z.enum(['all', 'needs_review', 'rights', 'unpublished']).default('all') }),
  output: z.array(
    z.object({
      templateId: uuid,
      typeKey: z.string(),
      channel,
      linkedPageId: z.string(),
      commitments: z.array(z.string()),
      isRightsTemplate: z.boolean(),
      status: z.string(),
      typeStatus: z.string(),
      currentVersionNo: z.number().int().nullable(),
      approverRole: z.string().nullable(),
      latestVersionId: uuid.nullable(),
      latestVersionNo: z.number().int().nullable(),
      latestStatus: z.string().nullable(),
      lintStatus: z.string().nullable(),
      lastSentAt: iso.nullable(),
    }),
  ),
});

const lintFinding = z.object({ rule: z.string(), severity: z.enum(['error', 'warning']), field: z.string(), message: z.string(), match: z.string().optional() });

/** `PreviewTemplate` (A-30 editor and every ops preview sheet). */
export const PreviewTemplate = queryDescriptor({
  name: 'comms.PreviewTemplate',
  input: z.object({ templateVersionId: uuid, sampleDataSet: z.string().default('sample') }),
  output: z.object({
    version: z.object({
      id: uuid,
      templateId: uuid,
      typeKey: z.string(),
      channel,
      versionNo: z.number().int(),
      status: z.string(),
      subject: z.string().nullable(),
      preheader: z.string().nullable(),
      headline: z.string().nullable(),
      bodySource: z.string(),
      factsSpec: z.array(z.object({ label: z.string(), variable: z.string(), format: z.string().optional() })),
      ctaLabel: z.string().nullable(),
      ctaRoute: z.string().nullable(),
      declaredVariables: z.record(z.string(), z.string()),
      copyGateKeys: z.array(z.string()),
      changeNote: z.string(),
      isAiDrafted: z.boolean(),
      createdBy: uuid,
      createdAt: iso,
      updatedAt: iso,
      publishedBy: uuid.nullable(),
      approverRole: z.string().nullable(),
      isRightsTemplate: z.boolean(),
      requiredVariables: z.array(z.string()),
    }),
    lint: z.object({ status: z.enum(['errors', 'warnings', 'pass']), findings: z.array(lintFinding), ruleVersion: z.number().int() }),
    rendered: z.object({ subject: z.string().nullable(), headline: z.string().nullable(), preheader: z.string().nullable(), text: z.string(), facts: z.array(z.object({ label: z.string(), value: z.string() })), ctaLabel: z.string().nullable(), ctaUrl: z.string().nullable() }).nullable(),
    history: z.array(z.object({ id: uuid, versionNo: z.number().int(), status: z.string(), lintStatus: z.string(), isAiDrafted: z.boolean(), changeNote: z.string(), createdAt: iso, approverRole: z.string().nullable() })),
  }),
});

/** `RenderPractitionerNotice` (22 §4.2): the published rendering a deciding module stores on its Decision Record. */
export const RenderPractitionerNotice = queryDescriptor({
  name: 'comms.RenderPractitionerNotice',
  input: z.object({ typeKey: z.string(), facts: z.record(z.string(), factValueSchema), locale: z.string().default('en'), timeZone: timeZone.default('UTC') }),
  output: z.object({ templateVersionId: uuid, subject: z.string().nullable(), textBody: z.string(), htmlBody: z.string().nullable(), facts: z.array(z.object({ label: z.string(), value: z.string() })), bodySha256: z.string().regex(/^[0-9a-f]{64}$/) }),
});

/** `GetMessageSnapshot` (E-40, E-41 "the email we sent"; the DR drawer). */
export const GetMessageSnapshot = queryDescriptor({
  name: 'comms.GetMessageSnapshot',
  input: z.object({ messageId: uuid.optional(), ref: z.string().optional() }),
  output: z
    .object({
      id: uuid,
      ref: z.string(),
      typeKey: z.string(),
      channel,
      status: z.string(),
      templateVersionId: uuid,
      decisionRecordId: uuid.nullable(),
      subject: z.string().nullable(),
      textBody: z.string().nullable(),
      facts: z.array(z.object({ label: z.string(), value: z.string() })),
      createdAt: iso,
      timeline: z.array(z.object({ event: z.string(), occurredAt: iso })),
    })
    .nullable(),
});

/** `ListMessagesForSubject` (A-10, A-17, A-22, A-01). */
export const ListMessagesForSubject = queryDescriptor({
  name: 'comms.ListMessagesForSubject',
  input: z.object({ subjectType: z.string(), subjectId: uuid }),
  output: z.array(z.object({ id: uuid, ref: z.string(), typeKey: z.string(), channel: z.string(), status: z.string(), statusReason: z.string().nullable(), createdAt: iso, sentAt: iso.nullable(), deliveredAt: iso.nullable() })),
});

/** `GetSendCapacity` (A-10, A-16 preflight; A-01 quota tile). */
export const GetSendCapacity = queryDescriptor({
  name: 'comms.GetSendCapacity',
  input: z.object({ count: z.number().int().min(0).default(0), priorityClass: z.enum(['p0_auth_security', 'p1_rights', 'p2_transactional', 'p3_nudge', 'p4_bulk']).default('p2_transactional') }),
  output: z.object({
    classes: z.array(z.object({ priorityClass: z.string(), dayRemaining: z.number().int(), monthRemaining: z.number().int() })),
    day: z.object({ limit: z.number().int(), used: z.number().int(), reserve: z.number().int(), deferred: z.number().int() }).nullable(),
    month: z.object({ limit: z.number().int(), used: z.number().int() }).nullable(),
    upgradeTriggered: z.boolean(),
    sendsNow: z.number().int(),
    sendsLater: z.number().int(),
    nextWindowAt: iso,
    failedRightsMessages: z.number().int(),
  }),
});

/** `GetInboundMessage` (24's subscribers). */
export const GetInboundMessage = queryDescriptor({
  name: 'comms.GetInboundMessage',
  input: z.object({ inboundMessageId: uuid }),
  output: z
    .object({
      id: uuid, textBody: z.string(), attachmentFileIds: z.array(uuid), threadKey: z.string().nullable(), fromAddressSha256: z.string(), targetType: z.string().nullable(), targetId: uuid.nullable(), receivedAt: iso,
      /** The sender's address and subject from the stored provider webhook, for 24's visitor tickets (24 §4.9); system and support only. */
      fromAddress: z.string().nullable(), subject: z.string().nullable(), messageIdSha256: z.string().nullable(),
    })
    .nullable(),
});

/** `ExportPractitionerData` (10's exporter registry, 34 §9.4, 35 R-125). */
export const ExportPractitionerData = queryDescriptor({
  name: 'comms.ExportPractitionerData',
  input: z.object({ userId: uuid }),
  output: z.object({
    messages: z.array(z.object({ ref: z.string(), typeKey: z.string(), channel: z.string(), status: z.string(), createdAt: iso, subject: z.string().nullable(), textBody: z.string().nullable() })),
    notifications: z.array(z.object({ title: z.string(), status: z.string(), createdAt: iso })),
    preferences: z.array(z.object({ category: z.string(), channel: z.string(), isEnabled: z.boolean(), digest: z.string() })),
    quietHours: z.object({ isEnabled: z.boolean(), startLocal: z.string(), endLocal: z.string(), timeZone: timeZone.nullable() }).nullable(),
  }),
});

const endpoint = z.object({
  id: uuid,
  url: z.string(),
  description: z.string().nullable(),
  eventTypes: z.array(z.string()),
  projectIds: z.array(uuid),
  apiVersion: z.string(),
  secretVersion: z.number().int(),
  status: z.string(),
  disabledReason: z.string().nullable(),
  failureStreak: z.number().int(),
  verifiedAt: iso.nullable(),
  createdAt: iso,
  lastDeliveryAt: iso.nullable(),
  lastStatusCode: z.number().int().nullable(),
});

/** `ListWebhookEndpoints` (L-17 webhooks section). */
export const ListWebhookEndpoints = queryDescriptor({ name: 'comms.ListWebhookEndpoints', input: z.object({ labOrgId: uuid }), output: z.array(endpoint) });

/** `ListWebhookDeliveries` (L-17 recent deliveries). */
export const ListWebhookDeliveries = queryDescriptor({
  name: 'comms.ListWebhookDeliveries',
  input: z.object({ labOrgId: uuid, limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(z.object({ id: uuid, endpointId: uuid, endpointUrl: z.string(), eventType: z.string(), status: z.string(), attemptCount: z.number().int(), lastStatusCode: z.number().int().nullable(), lastErrorClass: z.string().nullable(), nextAttemptAt: iso.nullable(), createdAt: iso, replayable: z.boolean() })),
});

/** `GetWebhookCatalogue` (public docs, §5.3.1). */
export const GetWebhookCatalogue = queryDescriptor({
  name: 'comms.GetWebhookCatalogue',
  input: z.object({}),
  output: z.object({ apiVersion: z.string(), signatureScheme: z.string(), events: z.array(z.object({ eventType: z.string(), sourceEvents: z.array(z.string()), payloadFields: z.array(z.string()), version: z.string() })) }),
});
