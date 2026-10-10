/**
 * Routing and desk actions that are events, not status changes (24 §3.1 note, §5.1): AssignTicket, RerouteTicket,
 * SetTicketPriority, LinkTicketItem / UnlinkTicketItem, RevealTicketRequester, BroadcastIncidentUpdate.
 */
import { defineCommand, fail, ok, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { SUPPORT_ERRORS } from '../domain/errors';
import { LAB_LINK_KINDS, tierClockCode, type Priority } from '../domain/routes';
import { canReadTicket, currentStaffMemberId, isAdvocateFor, staffCan, staffMayWrite } from '../infra/authz';
import { currentEscalations, insertEvent, insertLink, linksOf, removeLink, routeByKey, ticketById, updateTicket, type TicketRow } from '../infra/tickets-repo';
import { supersedeRound } from './_clock';
import { systemNote } from './thread';
import { isStaff } from './authorize';

function actorKind(ctx: CommandContext): string {
  return ctx.actor.kind === 'api_key' ? 'system' : ctx.actor.kind;
}

async function staffTicket(ctx: CommandContext, ticketId: string): Promise<TicketRow | null> {
  if (!(await canReadTicket(ctx.tx, ticketId))) return null;
  const t = await ticketById(ctx.tx, ticketId);
  if (t === null || (await staffMayWrite(ctx.tx, t)) === null) return null;
  return t;
}

export const AssignTicket = defineCommand({
  name: 'support.AssignTicket',
  input: z.object({ ticketId: z.uuid(), staffMemberId: z.uuid().optional(), team: z.enum(['support', 'advocacy', 'finance', 'delivery', 'security', 'privacy', 'content', 'welfare']).optional() }),
  output: z.object({ assigned: z.literal(true) }),
  consequential: false,
  errors: [SUPPORT_ERRORS.selfHandling.code, SUPPORT_ERRORS.assigneeExcluded.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const t = await staffTicket(ctx, input.ticketId);
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    const selfStaff = await currentStaffMemberId(ctx.tx);
    if (input.staffMemberId && t.requesterUserId !== null && input.staffMemberId === selfStaff && ctx.actor.userId === t.requesterUserId) return fail(SUPPORT_ERRORS.selfHandling);
    if (t.routeKey === 'good_standing' && t.requesterPractitionerId !== null && input.staffMemberId === selfStaff && (await isAdvocateFor(ctx.tx, t.requesterPractitionerId))) {
      // The current Advocate is excluded from deciding; assigning them to handle the review ticket is allowed, but
      // deciding lives in 18. No extra guard here [decided in build: 18 enforces the exclusion on the decision].
    }
    return ctx.asWriter('support', async (w) => {
      await updateTicket(w, t.id, { ...(input.staffMemberId ? { assignee_staff_id: input.staffMemberId } : {}), ...(input.team ? { assigned_team: input.team } : {}) });
      await insertEvent(w, { ticketId: t.id, eventType: 'assigned', detail: { team: input.team ?? t.assignedTeam, assignee_staff_id: input.staffMemberId ?? null }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const { SupportTicketAssigned } = await import('@pantheons/contracts/support');
      if (input.staffMemberId) {
        const e = await ctx.emit(SupportTicketAssigned, { ticket_id: t.id, assignee_staff_id: input.staffMemberId, team: input.team ?? t.assignedTeam }, { aggregateId: t.id, tenantId: t.labOrgId });
        if (!e.ok) return e;
      }
      return ok({ assigned: true as const });
    });
  },
});

export const RerouteTicket = defineCommand({
  name: 'support.RerouteTicket',
  input: z.object({ ticketId: z.uuid(), routeKey: z.string().regex(/^[a-z_]+$/), reasonCode: z.string().min(1).max(60) }),
  output: z.object({ rerouted: z.literal(true) }),
  consequential: false,
  errors: [SUPPORT_ERRORS.routeAudienceMismatch.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const t = await staffTicket(ctx, input.ticketId);
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    if (t.status === 'resolved') return fail(SUPPORT_ERRORS.invalidState);
    const route = await routeByKey(ctx.tx, input.routeKey);
    if (route === null || route.status !== 'active' || route.audience !== t.audience) return fail(SUPPORT_ERRORS.routeAudienceMismatch);
    const newCode = tierClockCode(route, t.priority, t.audience);
    return ctx.asWriter('support', async (w) => {
      const fresh = (await ticketById(w, t.id, true)) as TicketRow;
      await insertEvent(w, { ticketId: t.id, eventType: 'rerouted', detail: { from_route: t.routeKey, to_route: input.routeKey, reason_code: input.reasonCode }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const clock = await supersedeRound(ctx, w, fresh, newCode);
      if (!clock.ok) return clock;
      await updateTicket(w, t.id, { contact_route_id: route.id, assigned_team: route.defaultTeam, sla_tier_clock_code: newCode, current_clock_id: clock.value.currentClockId, reply_due_at: clock.value.replyDueAt, clock_round: clock.value.clockRound });
      return ok({ rerouted: true as const });
    });
  },
});

export const SetTicketPriority = defineCommand({
  name: 'support.SetTicketPriority',
  input: z.object({ ticketId: z.uuid(), priority: z.enum(['p1', 'p2', 'p3', 'p4']), reasonCode: z.enum(['impact_reassessed', 'requester_request', 'incident_linked']) }),
  output: z.object({ priority: z.string() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.notALabTicket.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const t = await staffTicket(ctx, input.ticketId);
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    if (t.audience !== 'lab') return fail(SUPPORT_ERRORS.notALabTicket);
    if (t.status === 'resolved') return fail(SUPPORT_ERRORS.invalidState);
    const route = await routeByKey(ctx.tx, t.routeKey);
    const newCode = tierClockCode(route ?? { slaClockCode: t.slaTierClockCode, audience: t.audience }, input.priority as Priority, 'lab');
    return ctx.asWriter('support', async (w) => {
      const fresh = (await ticketById(w, t.id, true)) as TicketRow;
      await insertEvent(w, { ticketId: t.id, eventType: 'priority_changed', detail: { from: t.priority, to: input.priority, reason_code: input.reasonCode }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      const clock = await supersedeRound(ctx, w, { ...fresh, priority: input.priority }, newCode);
      if (!clock.ok) return clock;
      await updateTicket(w, t.id, { priority: input.priority, sla_tier_clock_code: newCode, current_clock_id: clock.value.currentClockId, reply_due_at: clock.value.replyDueAt, clock_round: clock.value.clockRound });
      return ok({ priority: input.priority });
    });
  },
});

export const LinkTicketItem = defineCommand({
  name: 'support.LinkTicketItem',
  input: z.object({ ticketId: z.uuid(), kind: z.string().regex(/^[a-z_]+$/), targetId: z.uuid().optional(), targetRef: z.string().max(40).optional(), isRequesterVisible: z.boolean().default(true) }).refine((i) => i.targetId !== undefined || i.targetRef !== undefined),
  output: z.object({ linkId: z.uuid().nullable() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.linkKindForbiddenForLab.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const t = await staffTicket(ctx, input.ticketId);
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    if (t.labOrgId !== null && !LAB_LINK_KINDS.includes(input.kind)) return fail(SUPPORT_ERRORS.linkKindForbiddenForLab);
    return ctx.asWriter('support', async (w) => {
      const id = await insertLink(w, { ticketId: t.id, linkKind: input.kind, targetId: input.targetId ?? null, targetRef: input.targetRef ?? null, targetLabOrgId: null, addedByKind: 'staff', isRequesterVisible: input.kind === 'ts_signal' ? false : input.isRequesterVisible, createdBy: ctx.actor.userId });
      if (id) await insertEvent(w, { ticketId: t.id, eventType: 'linked', detail: { link_kind: input.kind }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
      return ok({ linkId: id });
    });
  },
});

export const UnlinkTicketItem = defineCommand({
  name: 'support.UnlinkTicketItem',
  input: z.object({ ticketId: z.uuid(), kind: z.string(), target: z.string().max(40) }),
  output: z.object({ removed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const t = await staffTicket(ctx, input.ticketId);
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    return ctx.asWriter('support', async (w) => ok({ removed: await removeLink(w, t.id, input.kind, input.target) }));
  },
});

/** Reveal the requester's contact details with a purpose, audited; never a practitioner identity on a lab ticket. */
export const RevealTicketRequester = defineCommand({
  name: 'support.RevealTicketRequester',
  input: z.object({ ticketId: z.uuid(), purposeCode: z.enum(['support_request', 'safety', 'legal_request']) }),
  output: z.object({ userId: z.uuid().nullable(), email: z.string().nullable(), practitionerId: z.uuid().nullable() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.revealNotAllowed.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'support:reveal_pii'))) return fail(SUPPORT_ERRORS.revealNotAllowed);
    const t = (await canReadTicket(ctx.tx, input.ticketId)) ? await ticketById(ctx.tx, input.ticketId) : null;
    if (t === null) return fail(SUPPORT_ERRORS.notFound);
    if (t.audience === 'lab') return fail({ ...SUPPORT_ERRORS.revealNotAllowed, details: { reason: 'lab_ticket_has_no_practitioner_identity' } });
    await ctx.asWriter('support', async () => {
      await ctx.recordAudit({ action: 'reveal_pii', objectType: 'ticket', objectId: t.id, subjectUserId: t.requesterUserId ?? null, subjectPractitionerId: t.requesterPractitionerId ?? null, labOrgId: t.labOrgId ?? null, purposeCode: input.purposeCode });
    });
    return ok({ userId: t.requesterUserId, email: t.requesterEmail, practitionerId: t.requesterPractitionerId });
  },
});

/** One public reply to every open ticket tagged with an incident (24 §4.12 item 3); each stops its clock. */
export const BroadcastIncidentUpdate = defineCommand({
  name: 'support.BroadcastIncidentUpdate',
  input: z.object({ incidentId: z.uuid(), body: z.string().trim().min(40).max(10_000), audiences: z.array(z.enum(['practitioner', 'lab', 'visitor'])).min(1) }),
  output: z.object({ posted: z.number().int() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.noTaggedTickets.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'support:write')) || !(await staffCan(ctx.tx, 'support:configure'))) return fail(SUPPORT_ERRORS.revealNotAllowed);
    const { ticketsWhere } = await import('../infra/tickets-repo');
    const open = await ticketsWhere(ctx.tx, `t.incident_id = $1 and t.status in ('open','reopened') and t.audience = any($2)`, [input.incidentId, input.audiences], 500);
    if (open.length === 0) return fail(SUPPORT_ERRORS.noTaggedTickets);
    const author = await (await import('./_staff')).staffAuthor(ctx);
    return ctx.asWriter('support', async (w) => {
      let posted = 0;
      for (const t of open) {
        const fresh = (await ticketById(w, t.id, true)) as TicketRow;
        if (fresh.status !== 'open' && fresh.status !== 'reopened') continue;
        await systemNote(ctx, w, t.id, input.body, 'public');
        const { stopRound, startRound } = await import('./_clock');
        const s = await stopRound(ctx, w, fresh, 'staff_replied');
        if (!s.ok) return s;
        const restarted = await startRound(ctx, w, fresh, fresh.slaTierClockCode);
        if (!restarted.ok) return restarted;
        await updateTicket(w, t.id, { current_clock_id: restarted.value.currentClockId, reply_due_at: restarted.value.replyDueAt, clock_round: restarted.value.clockRound, first_human_reply_at: fresh.firstHumanReplyAt ?? ctx.now, is_overdue: false, overdue_escalated_role: null });
        void author;
        posted += 1;
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'incident', objectId: input.incidentId, details: { broadcast_tickets: posted } });
      return ok({ posted });
    });
  },
});
