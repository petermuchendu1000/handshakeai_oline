/**
 * Opening tickets (24 §3.1, §4.2, §4.9, §5.1): OpenTicket (practitioner, lab member), OpenPublicTicket (visitor,
 * Turnstile verified by the flow), OpenSystemTicket (consumers) and OpenTicketFromEmail (the static support@ route).
 * Links are pointers: the owning module's query re-reads them under the viewer, so a link never widens access
 * (24 §2.2 ticket_links) [decided in build: link resolution through owning queries waits for their descriptors; kinds
 * are checked against the route and the lab rule].
 */
import { sqlOf } from '@pantheons/db';
import { defineCommand, fail, idempotencyKeySchema, ok, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { SUPPORT_ERRORS } from '../domain/errors';
import { normaliseEmail } from '../domain/hash';
import { LAB_LINK_KINDS, routeServes, type Audience } from '../domain/routes';
import { aiAnswerById } from '../infra/ai-repo';
import { labCan } from '../infra/authz';
import { readNumber } from '../infra/parameters';
import { messageExistsByEmailKey, messageExistsByInbound, openSystemTicketWithKey, openTicketsOf, routeByKey, ticketById, ticketByThreadKey, visitorTicketsToday, type RouteRow } from '../infra/tickets-repo';
import { openTicketCore, type Opened } from './_open';
import { aalOk, isLabMember, isPractitioner, isSupportSystem } from './authorize';

const linkInput = z.object({ kind: z.string().regex(/^[a-z_]+$/), id: z.uuid().optional(), ref: z.string().max(40).optional() }).refine((l) => l.id !== undefined || l.ref !== undefined);
const pageId = z.string().regex(/^[MEWLAS]-[0-9]{2}$/);
const openedOutput = z.object({ ticketId: z.uuid(), ref: z.string(), clockId: z.uuid().nullable(), replyDueAt: z.string().nullable() });

function routeUsable(route: RouteRow | null, audience: Audience): route is RouteRow {
  return route !== null && route.status === 'active' && routeServes(route, audience) && route.redirectKind !== 'welfare_request';
}

async function filesClean(ctx: CommandContext, fileIds: readonly string[]): Promise<boolean> {
  if (fileIds.length === 0) return true;
  const rows = await sqlOf(ctx.tx)<{ n: number }[]>`select count(*)::int as n from platform.files where id = any (${fileIds as string[]}::uuid[]) and scan_status = 'clean'`;
  return (rows[0]?.n ?? 0) === fileIds.length;
}

export const OpenTicket = defineCommand({
    name: 'support.OpenTicket',
    input: z.object({
      routeKey: z.string().regex(/^[a-z_]+$/),
      subject: z.string().trim().min(3).max(200),
      body: z.string().trim().min(1).max(10_000),
      priority: z.enum(['p1', 'p2', 'p3', 'p4']).optional(),
      projectId: z.uuid().optional(),
      links: z.array(linkInput).max(5).default([]),
      fileIds: z.array(z.uuid()).max(5).default([]),
      errorRefCode: z.string().regex(/^ERR-[0-9A-HJKMNP-TV-Z]{4,6}$/).optional(),
      originPageId: pageId,
      aiAnswerId: z.uuid().optional(),
      includeAiAnswer: z.boolean().default(false),
      // 26 §2.2's own rule (8–255), not `max(100)` with no floor: this command is claimed by the kernel, and a
      // 1–7 character key passed zod, then failed `ck_idempotency_keys__key` inside the claim and aborted the
      // transaction — reaching the caller as an opaque `SUPPORT.INTERNAL {"sqlstate":"25P02"}` (ADR-0042).
      idempotencyKey: idempotencyKeySchema().optional(),
    }),
    output: openedOutput,
    consequential: false,
    errors: [SUPPORT_ERRORS.routeNotAvailable.code, SUPPORT_ERRORS.priorityRequired.code, SUPPORT_ERRORS.linkKindForbiddenForLab.code, SUPPORT_ERRORS.tooManyOpenTickets.code, SUPPORT_ERRORS.attachmentNotClean.code],
    authorize: (actor) => isPractitioner(actor) || isLabMember(actor),
    handler: async (ctx, input) => {
      const audience: Audience = ctx.actor.kind === 'lab_member' ? 'lab' : 'practitioner';
      const route = await routeByKey(ctx.tx, input.routeKey);
      if (!routeUsable(route, audience) || route.redirectKind === 'privacy_request' || route.key.startsWith('system_')) return fail({ ...SUPPORT_ERRORS.routeNotAvailable, details: { routeKey: input.routeKey } });
      if (!aalOk(ctx.actor, route.allowsAal1Session)) return fail({ ...SUPPORT_ERRORS.routeNotAvailable, details: { reason: 'aal2_required' } });
      const labOrgId = audience === 'lab' ? (ctx.actor.labOrgId as string) : null;
      if (labOrgId !== null) {
        if (!(await labCan(ctx.tx, labOrgId, 'support_tickets:write', input.projectId ?? null))) return fail({ ...SUPPORT_ERRORS.routeNotAvailable, details: { reason: 'permission' } });
        if (route.priorityRequired && input.priority === undefined) return fail(SUPPORT_ERRORS.priorityRequired);
        if (input.links.some((l) => !LAB_LINK_KINDS.includes(l.kind))) return fail(SUPPORT_ERRORS.linkKindForbiddenForLab);
      }
      if (input.links.some((l) => !route.contextLinkKinds.includes(l.kind) && l.kind !== 'error_ref')) return fail({ ...SUPPORT_ERRORS.linkNotVisible, details: { reason: 'kind_not_offered_by_route' } });
      const max = await readNumber(ctx, 'support.open_tickets_max_per_requester');
      if (!max.ok) return max;
      if ((await openTicketsOf(ctx.tx, ctx.actor.userId as string)) >= max.value) return fail(SUPPORT_ERRORS.tooManyOpenTickets);
      if (!(await filesClean(ctx, input.fileIds))) return fail(SUPPORT_ERRORS.attachmentNotClean);
      let aiText: string | null = null;
      if (input.aiAnswerId) {
        const a = await aiAnswerById(ctx.tx, input.aiAnswerId);
        if (a === null || a.requesterUserId !== ctx.actor.userId || a.purpose !== 'requester_instant' || a.contactRouteId !== route.id) return fail({ ...SUPPORT_ERRORS.notFound, details: { aiAnswerId: 'not_yours' } });
        aiText = a.status === 'generated' ? a.answerText : null;
      }
      const links = [...input.links.map((l) => ({ kind: l.kind, id: l.id ?? null, ref: l.ref ?? null })), ...(input.errorRefCode ? [{ kind: 'error_ref', id: null, ref: input.errorRefCode }] : [])];
      return ctx.asWriter('support', async (w) =>
        openTicketCore(ctx, w, {
          route, audience, originChannel: 'in_app', originPageId: input.originPageId, requesterUserId: ctx.actor.userId, requesterPractitionerId: ctx.actor.practitionerId ?? null,
          requesterEmail: null, requesterEmailSha256: null, labOrgId, projectId: input.projectId ?? null, subject: input.subject, body: input.body, priority: input.priority ?? null,
          links, fileIds: input.fileIds, errorRefCode: input.errorRefCode ?? null, aiAnswerId: input.aiAnswerId ?? null, includeAiAnswer: input.includeAiAnswer, aiAnswerText: aiText,
          firstMessage: { authorKind: 'requester', visibility: 'public', source: 'app', inboundMessageId: null, emailMessageKeySha256: null },
          startedAt: null, followUpOfTicketId: null, openedDetail: {},
        }),
      );
  },
});

/** Visitors (M-16, S-19, S-21, S-06): the flow verified Turnstile and hashed the address with 10's keyed hash. */
export const OpenPublicTicket = defineCommand({
  name: 'support.OpenPublicTicket',
  input: z.object({
    routeKey: z.string().regex(/^[a-z_]+$/),
    email: z.email().max(320),
    emailSha256: z.string().regex(/^[0-9a-f]{64}$/),
    subject: z.string().trim().min(3).max(200),
    body: z.string().trim().min(1).max(10_000),
    originPageId: pageId,
    captchaVerified: z.literal(true),
  }),
  output: openedOutput,
  consequential: false,
  errors: [SUPPORT_ERRORS.routeNotAvailable.code, SUPPORT_ERRORS.rateLimited.code],
  authorize: (actor) => actor.kind === 'anonymous',
  handler: async (ctx, input) => {
    const route = await routeByKey(ctx.tx, input.routeKey);
    if (!routeUsable(route, 'visitor') || route.redirectKind === 'privacy_request') return fail({ ...SUPPORT_ERRORS.routeNotAvailable, details: { routeKey: input.routeKey } });
    const perDay = await readNumber(ctx, 'support.visitor_tickets_per_email_per_day');
    if (!perDay.ok) return perDay;
    return ctx.asWriter('support', async (w) => {
      if ((await visitorTicketsToday(w, input.emailSha256)) >= perDay.value) return fail(SUPPORT_ERRORS.rateLimited);
      return openTicketCore(ctx, w, {
        route, audience: 'visitor', originChannel: 'public_form', originPageId: input.originPageId, requesterUserId: null, requesterPractitionerId: null,
        requesterEmail: normaliseEmail(input.email), requesterEmailSha256: input.emailSha256, labOrgId: null, projectId: null, subject: input.subject, body: input.body, priority: null,
        links: [], fileIds: [], errorRefCode: null, aiAnswerId: null, includeAiAnswer: false, aiAnswerText: null,
        firstMessage: { authorKind: 'requester', visibility: 'public', source: 'app', inboundMessageId: null, emailMessageKeySha256: null },
        startedAt: null, followUpOfTicketId: null, openedDetail: {},
      });
    });
  },
});

/** Consumers (24 §4.11 items 3–4): one open ticket per dedupe key; the facts go in an internal note. */
export const OpenSystemTicket = defineCommand({
  name: 'support.OpenSystemTicket',
  input: z.object({
    routeKey: z.enum(['system_rights_message_undelivered', 'system_webhook_disabled']),
    subject: z.string().min(3).max(200),
    note: z.string().min(1).max(4000),
    links: z.array(z.object({ kind: z.string(), id: z.uuid().nullable(), ref: z.string().max(40).nullable() })).max(5).default([]),
    labOrgId: z.uuid().nullable().default(null),
    dedupeKey: z.string().min(1).max(200),
  }),
  output: openedOutput.extend({ deduplicated: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSupportSystem(actor),
  handler: async (ctx, input) => {
    const route = await routeByKey(ctx.tx, input.routeKey);
    if (!routeUsable(route, 'system')) return fail(SUPPORT_ERRORS.routeNotAvailable);
    const existing = await openSystemTicketWithKey(ctx.tx, input.dedupeKey);
    if (existing !== null) {
      const t = await ticketById(ctx.tx, existing);
      return ok({ ticketId: existing, ref: t?.ref ?? '', clockId: t?.currentClockId ?? null, replyDueAt: t?.replyDueAt ?? null, deduplicated: true });
    }
    const opened = await ctx.asWriter('support', (w) =>
      openTicketCore(ctx, w, {
        route, audience: 'system', originChannel: 'system', originPageId: null, requesterUserId: null, requesterPractitionerId: null, requesterEmail: null, requesterEmailSha256: null,
        labOrgId: input.labOrgId, projectId: null, subject: input.subject, body: input.note, priority: null, links: input.links, fileIds: [], errorRefCode: null,
        aiAnswerId: null, includeAiAnswer: false, aiAnswerText: null,
        firstMessage: { authorKind: 'system', visibility: 'internal_note', source: 'system', inboundMessageId: null, emailMessageKeySha256: null },
        startedAt: null, followUpOfTicketId: null, openedDetail: { dedupe_key: input.dedupeKey },
      }),
    );
    return opened.ok ? ok({ ...opened.value, deduplicated: false }) : opened;
  },
});

/**
 * Static support@ mail (24 §4.9, 35 R-149): the consumer resolved the sender with iam.FindUserByContactHash and read
 * the message from 22. A mail in a known thread appends to its ticket; otherwise a ticket opens with the clock
 * started at the received time.
 */
export const OpenTicketFromEmail = defineCommand({
  name: 'support.OpenTicketFromEmail',
  input: z.object({
    inboundMessageId: z.uuid(),
    threadKey: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    messageKeySha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    receivedAt: z.string(),
    body: z.string().min(1).max(10_000),
    subject: z.string().max(200).nullable(),
    sender: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('practitioner'), userId: z.uuid(), practitionerId: z.uuid() }),
      z.object({ kind: z.literal('lab_member'), userId: z.uuid(), labOrgId: z.uuid() }),
      z.object({ kind: z.literal('visitor'), email: z.email().max(320), emailSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
    ]),
  }),
  output: z.object({ ticketId: z.uuid().nullable(), ref: z.string().nullable(), appended: z.boolean(), duplicate: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSupportSystem(actor),
  handler: async (ctx, input) => {
    if ((input.messageKeySha256 && (await messageExistsByEmailKey(ctx.tx, input.messageKeySha256))) || (await messageExistsByInbound(ctx.tx, input.inboundMessageId))) {
      return ok({ ticketId: null, ref: null, appended: false, duplicate: true });
    }
    if (input.threadKey !== null) {
      const ticketId = await ticketByThreadKey(ctx.tx, input.threadKey);
      if (ticketId !== null) return ok({ ticketId, ref: null, appended: true, duplicate: false });
    }
    const audience: Audience = input.sender.kind === 'practitioner' ? 'practitioner' : input.sender.kind === 'lab_member' ? 'lab' : 'visitor';
    const route = await routeByKey(ctx.tx, audience === 'practitioner' ? 'something_else' : audience === 'lab' ? 'lab_other' : 'visitor_general');
    if (!routeUsable(route, audience)) return fail(SUPPORT_ERRORS.routeNotAvailable);
    const subject = (input.subject ?? '').trim().length >= 3 ? (input.subject as string).trim().slice(0, 200) : 'Email to support';
    const opened = await ctx.asWriter('support', (w) =>
      openTicketCore(ctx, w, {
        route, audience, originChannel: 'support_email', originPageId: null,
        requesterUserId: input.sender.kind === 'visitor' ? null : input.sender.userId,
        requesterPractitionerId: input.sender.kind === 'practitioner' ? input.sender.practitionerId : null,
        requesterEmail: input.sender.kind === 'visitor' ? normaliseEmail(input.sender.email) : null,
        requesterEmailSha256: input.sender.kind === 'visitor' ? input.sender.emailSha256 : null,
        labOrgId: input.sender.kind === 'lab_member' ? input.sender.labOrgId : null, projectId: null, subject, body: input.body,
        priority: audience === 'lab' ? 'p3' : null, links: [], fileIds: [], errorRefCode: null, aiAnswerId: null, includeAiAnswer: false, aiAnswerText: null,
        firstMessage: { authorKind: 'requester', visibility: 'public', source: 'support_email', inboundMessageId: input.inboundMessageId, emailMessageKeySha256: input.messageKeySha256 },
        startedAt: input.receivedAt, followUpOfTicketId: null, openedDetail: input.threadKey ? { thread_key: input.threadKey } : {},
      }),
    );
    if (!opened.ok) return opened;
    const o: Opened = opened.value;
    return ok({ ticketId: o.ticketId, ref: o.ref, appended: false, duplicate: false });
  },
});
