/**
 * Typed query descriptors for module 24 (24 §5.2; 33 §2.4 step 1), hand-written beside the generated names.
 * `support.GetTicketNotificationFacts` answers 22's facts contract (`comms` factsQueryInputSchema / OutputSchema) for
 * the ticket and privacy-request notification types.
 */
import { queryDescriptor, timeZoneOrUtcSchema } from '@pantheons/kernel';
import { z } from 'zod';
import { factsQueryInputSchema, factsQueryOutputSchema } from '../comms/descriptors';

/**
 * A time zone in a query **output** coerces to UTC rather than refusing (`timeZoneOrUtcSchema`), the opposite of
 * the rule a chosen input gets. See ADR-0037. `executeQuery` returns `output.data`, so the coercion is what the
 * reader is handed and no renderer can be passed a zone `Intl.DateTimeFormat` throws on; a refusal would instead
 * fail the whole query for a reader that did not write the row and cannot fix it, over one stored string that
 * only decides how a date reads. The owning module refuses a bad zone at the write.
 */
const timeZone = timeZoneOrUtcSchema;

const uuid = z.uuid();
const iso = z.string();
const audience = z.enum(['practitioner', 'lab', 'visitor', 'system']);
const priority = z.enum(['p1', 'p2', 'p3', 'p4']);
const ticketStatus = z.enum(['open', 'waiting_on_requester', 'resolved', 'reopened']);

export const contactRouteViewSchema = z.object({
  key: z.string(),
  labelKey: z.string(),
  audience,
  redirectKind: z.string(),
  aiAnswerAllowed: z.boolean(),
  priorityRequired: z.boolean(),
  defaultPriority: priority.nullable(),
  contextLinkKinds: z.array(z.string()),
  slaClockCode: z.string().nullable(),
  /** Target value and unit from the parameter (00 §12.3); the page renders it, never a literal. */
  target: z.object({ value: z.number(), unit: z.enum(['business_hours', 'hours', 'calendar_days', 'business_days']) }).nullable(),
  /** `platform.PreviewDueAt` for a clock started now (35 R-137). */
  replyByPreview: iso.nullable(),
});

const advocateSchema = z.object({ staffMemberId: uuid, firstName: z.string().nullable(), sinceAt: iso }).nullable();

export const GetContactOptions = queryDescriptor({
  name: 'support.GetContactOptions',
  input: z.object({ pageId: z.string().regex(/^[MEWLAS]-[0-9]{2}$/).optional(), audience: audience.optional() }),
  output: z.object({ audience, routes: z.array(contactRouteViewSchema), advocate: advocateSchema, ledgerFigure: z.object({ value: z.number(), n: z.number().int(), asOf: iso }).nullable(), incidentBanner: z.boolean() }),
});

export const GetHelpHome = queryDescriptor({
  name: 'support.GetHelpHome',
  input: z.object({ pageId: z.string().optional() }),
  output: z.object({
    chips: z.array(z.object({ ruleKey: z.string(), labelKey: z.string(), articleRoute: z.string() })),
    categories: z.array(z.object({ key: z.string(), labelKey: z.string() })),
    articles: z.array(z.object({ slug: z.string(), title: z.string(), snippet: z.string() })),
    contentAvailable: z.boolean(),
    humanTarget: z.object({ value: z.number(), unit: z.string() }).nullable(),
  }),
});

export const GetHelpForPage = queryDescriptor({
  name: 'support.GetHelpForPage',
  input: z.object({ pageId: z.string() }),
  output: z.object({ articles: z.array(z.object({ slug: z.string(), title: z.string(), snippet: z.string() })), humanTarget: z.object({ value: z.number(), unit: z.string() }).nullable() }),
});

export const GetHelpArticleView = queryDescriptor({
  name: 'support.GetHelpArticleView',
  input: z.object({ slug: z.string().min(1).max(200) }),
  output: z.object({ slug: z.string(), title: z.string(), summary: z.string().nullable(), bodyMarkdown: z.string(), humanTarget: z.object({ value: z.number(), unit: z.string() }).nullable() }).nullable(),
});

export const PreviewTicketContext = queryDescriptor({
  name: 'support.PreviewTicketContext',
  input: z.object({ routeKey: z.string(), context: z.array(z.object({ kind: z.string(), id: uuid.optional(), ref: z.string().max(40).optional() })).max(5) }),
  output: z.object({ chips: z.array(z.object({ kind: z.string(), id: uuid.nullable(), ref: z.string().nullable(), visible: z.boolean() })), redirectKind: z.string() }),
});

export const ticketSummarySchema = z.object({
  id: uuid, ref: z.string(), routeKey: z.string(), labelKey: z.string(), subject: z.string(), status: ticketStatus, priority: priority.nullable(),
  replyDueAt: iso.nullable(), isOverdue: z.boolean(), overdueEscalatedRole: z.string().nullable(), updatedAt: iso, createdAt: iso, audience,
  assignedTeam: z.string(), assigneeStaffId: uuid.nullable(), requesterLabel: z.string(),
});

export const ListTickets = queryDescriptor({
  name: 'support.ListTickets',
  input: z.object({ status: z.enum(['open', 'waiting_on_requester', 'resolved', 'all']).default('all'), limit: z.number().int().min(1).max(100).default(50) }),
  output: z.object({ tickets: z.array(ticketSummarySchema) }),
});

export const GetTicket = queryDescriptor({
  name: 'support.GetTicket',
  input: z.object({ ticketId: uuid.optional(), ref: z.string().regex(/^TK-[0-9A-HJKMNP-TV-Z]{6}$/i).optional() }),
  output: z
    .object({
      ticket: ticketSummarySchema.extend({ reopenUntil: iso.nullable(), resolutionCode: z.string().nullable(), requesterUnreachable: z.boolean(), lockVersion: z.number().int(), clockRound: z.number().int(), firstHumanReplyAt: iso.nullable() }),
      messages: z.array(z.object({ id: uuid, seq: z.number().int(), authorKind: z.string(), authorLabel: z.string().nullable(), visibility: z.string(), body: z.string().nullable(), aiAssisted: z.boolean(), recordedAt: iso })),
      links: z.array(z.object({ kind: z.string(), id: uuid.nullable(), ref: z.string().nullable() })),
      escalations: z.array(z.object({ id: uuid, targetKind: z.string(), handoffState: z.string(), resultRef: z.string().nullable(), requesterLabelKey: z.string() })),
      timeline: z.array(z.object({ eventType: z.string(), toStatus: z.string().nullable(), recordedAt: iso })),
      rating: z.number().int().nullable(),
      viewer: z.enum(['requester', 'lab', 'staff', 'advocate']),
    })
    .nullable(),
});

export const GetLabSupport = queryDescriptor({
  name: 'support.GetLabSupport',
  input: z.object({ projectId: uuid.optional() }),
  output: z.object({
    team: z.array(z.object({ slot: z.string(), memberKind: z.string(), displayName: z.string(), availableNow: z.boolean(), hours: z.string(), timeZone, preferredChannel: z.string(), bookingUrl: z.string().nullable(), isDeputyCover: z.boolean() })),
    targets: z.array(z.object({ priority, value: z.number().nullable(), unit: z.string(), outOfHoursText: z.string().nullable() })),
    tickets: z.array(ticketSummarySchema),
    categories: z.array(z.object({ key: z.string(), labelKey: z.string(), redirectKind: z.string() })),
    sharedChannel: z.object({ kind: z.string(), label: z.string().nullable() }),
  }),
});

export const GetSupportQueue = queryDescriptor({
  name: 'support.GetSupportQueue',
  input: z.object({ team: z.string().optional(), status: z.enum(['awaiting_staff', 'waiting_on_requester', 'resolved', 'all']).default('awaiting_staff'), mine: z.boolean().default(false), limit: z.number().int().min(1).max(200).default(100) }),
  output: z.object({
    tickets: z.array(ticketSummarySchema),
    counts: z.object({ awaitingStaff: z.number().int(), overdue: z.number().int(), waitingOnRequester: z.number().int() }),
    privacy: z.array(z.object({ id: uuid, ref: z.string(), requestType: z.string(), status: z.string(), dueAt: iso })),
  }),
});

export const GetSupportHealth = queryDescriptor({
  name: 'support.GetSupportHealth',
  input: z.object({}),
  output: z.object({
    byRoute: z.array(z.object({ routeKey: z.string(), firstReplies: z.number().int(), met: z.number().int(), missed: z.number().int() })),
    ai: z.object({ generated: z.number().int(), helpful: z.number().int(), sentAnyway: z.number().int() }),
    ratings: z.object({ count: z.number().int(), average: z.number().nullable() }),
    reopenRateBps: z.number().int().nullable(),
    unexplainedBreaches: z.number().int(),
  }),
});

export const GetTicketNotificationFacts = queryDescriptor({ name: 'support.GetTicketNotificationFacts', input: factsQueryInputSchema, output: factsQueryOutputSchema });

export const ListTicketsLinkedTo = queryDescriptor({
  name: 'support.ListTicketsLinkedTo',
  input: z.object({ linkKind: z.string(), targetIds: z.array(uuid).min(1).max(100) }),
  output: z.array(z.object({ targetId: uuid, ticketRef: z.string(), status: ticketStatus, routeKey: z.string() })),
});

export const GetAdvocate = queryDescriptor({
  name: 'support.GetAdvocate',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ staffMemberId: uuid, firstName: z.string().nullable(), sinceAt: iso, scope: z.enum(['practitioner', 'default']) }).nullable(),
});

export const privacyRequestViewSchema = z.object({
  id: uuid, ref: z.string(), requestType: z.string(), regime: z.string(), status: z.string(), receivedAt: iso, dueAt: iso, identityStatus: z.string(),
  extensionReasonCode: z.string().nullable(), decisionRecordId: uuid.nullable(), ticketRef: z.string().nullable(), closedAt: iso.nullable(),
  timeline: z.array(z.object({ eventType: z.string(), toStatus: z.string().nullable(), recordedAt: iso })),
});

export const ListPrivacyRequests = queryDescriptor({
  name: 'support.ListPrivacyRequests',
  input: z.object({ status: z.enum(['open', 'closed', 'all']).default('all'), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ requests: z.array(privacyRequestViewSchema.omit({ timeline: true })) }),
});

export const GetPrivacyRequest = queryDescriptor({
  name: 'support.GetPrivacyRequest',
  input: z.object({ privacyRequestId: uuid.optional(), ref: z.string().regex(/^PV-[0-9A-HJKMNP-TV-Z]{6}$/i).optional() }),
  output: privacyRequestViewSchema.extend({ description: z.string().nullable(), dataCategories: z.array(z.string()), requesterKind: z.string(), fulfilmentRefs: z.array(z.object({ module: z.string(), kind: z.string(), id: z.string() })) }).nullable(),
});

export const ExportPractitionerData = queryDescriptor({
  name: 'support.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ module: z.literal('support'), parts: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))) }),
});
