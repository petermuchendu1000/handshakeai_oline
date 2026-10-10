/** Ticket and desk queries (24 §5.2). Visibility is RLS plus these statements; staff see masked PII. */
import { sqlOf } from '@pantheons/db';
import { defineQuery, ok } from '@pantheons/kernel';
import { GetSupportQueue, GetTicket, ListTickets, ListTicketsLinkedTo, type ticketSummarySchema } from '@pantheons/contracts/support';
import type { z } from 'zod';
import { roleLabelOf } from '../commands/authorize';
import { canReadTicket, isAdvocateFor, staffCan, staffMayWrite } from '../infra/authz';
import { currentEscalations, eventsOf, linksOf, messagesOf, ratingOf, ticketByRef, ticketById, ticketsWhere, type TicketRow } from '../infra/tickets-repo';
import { privacyWhere } from '../infra/privacy-repo';

function summary(t: TicketRow): z.infer<typeof ticketSummarySchema> {
  return {
    // The route's own `label_key` from support.contact_routes, never a key built from the route key: the catalogue
    // has no `topic.<route_key>` entry, so that fell back to the literal word "Topic" in every queue and list cell.
    id: t.id, ref: t.ref, routeKey: t.routeKey, labelKey: t.labelKey, subject: t.subject, status: t.status, priority: t.priority, replyDueAt: t.replyDueAt,
    isOverdue: t.isOverdue, overdueEscalatedRole: t.overdueEscalatedRole, updatedAt: t.updatedAt, createdAt: t.createdAt, audience: t.audience,
    assignedTeam: t.assignedTeam, assigneeStaffId: t.assigneeStaffId, requesterLabel: t.requesterPractitionerId ? 'Practitioner' : t.audience === 'lab' ? 'Lab member' : t.requesterEmail ?? 'Visitor',
  };
}

export const listTicketsQuery = defineQuery(ListTickets, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const clauses = ['(t.requester_user_id = app.uid()'];
    clauses[0] += " or (t.lab_org_id is not null and app.has_lab_permission(t.lab_org_id, 'support_tickets:read')))";
    const status = input.status === 'all' ? '' : ` and t.status = '${input.status}'`;
    const tickets = await ticketsWhere(ctx.tx, `${clauses[0]}${status}`, [], input.limit);
    return ok({ tickets: tickets.map(summary) });
  },
});

export const getTicketQuery = defineQuery(GetTicket, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff' || actor.kind === 'anonymous',
  handler: async (ctx, input) => {
    const t = input.ticketId ? await ticketById(ctx.tx, input.ticketId) : input.ref ? await ticketByRef(ctx.tx, input.ref) : null;
    if (t === null || !(await canReadTicket(ctx.tx, t.id))) return ok(null);
    const isStaff = ctx.actor.kind === 'staff';
    const staffScope = isStaff ? await staffMayWrite(ctx.tx, t) : null;
    const viewer = t.requesterUserId !== null && t.requesterUserId === ctx.actor.userId ? 'requester' : staffScope === 'advocate' ? 'advocate' : isStaff ? 'staff' : 'lab';
    const includeInternal = isStaff;
    const messages = await messagesOf(ctx.tx, t.id, includeInternal);
    const links = await linksOf(ctx.tx, t.id, isStaff);
    const escalations = (await currentEscalations(ctx.tx, t.id)).filter((e) => isStaff || e.isRequesterVisible);
    const timeline = (await eventsOf(ctx.tx, t.id)).filter((e) => isStaff || ['opened', 'status_changed', 'escalated', 'overdue', 'priority_changed'].includes(e.eventType)).map((e) => ({ eventType: e.eventType, toStatus: e.toStatus, recordedAt: e.recordedAt }));
    return ok({
      ticket: { ...summary(t), reopenUntil: t.reopenUntil, resolutionCode: t.resolutionCode, requesterUnreachable: t.requesterUnreachable, lockVersion: t.lockVersion, clockRound: t.clockRound, firstHumanReplyAt: t.firstHumanReplyAt },
      messages: messages.map((m) => ({ id: m.id, seq: m.seq, authorKind: m.authorKind, authorLabel: m.authorPublicLabel, visibility: m.visibility, body: m.body, aiAssisted: m.aiAssisted, recordedAt: m.recordedAt })),
      links: links.map((l) => ({ kind: l.linkKind, id: l.targetId, ref: l.targetRef })),
      escalations: escalations.map((e) => ({ id: e.id, targetKind: e.targetKind, handoffState: e.handoffState, resultRef: e.resultRef, requesterLabelKey: e.requesterLabelKey })),
      timeline, rating: await ratingOf(ctx.tx, t.id, t.resolutionNo), viewer,
    });
  },
});

export const getSupportQueueQuery = defineQuery(GetSupportQueue, {
  authorize: (actor) => actor.kind === 'staff',
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'support:read_masked'))) return ok({ tickets: [], counts: { awaitingStaff: 0, overdue: 0, waitingOnRequester: 0 }, privacy: [] });
    const statusClause = input.status === 'awaiting_staff' ? "t.status in ('open','reopened')" : input.status === 'all' ? 'true' : `t.status = '${input.status === 'waiting_on_requester' ? 'waiting_on_requester' : 'resolved'}'`;
    const teamClause = input.team ? ` and t.assigned_team = '${input.team.replace(/[^a-z_]/g, '')}'` : '';
    const tickets = await ticketsWhere(ctx.tx, `${statusClause}${teamClause}`, [], input.limit);
    const counts = await sqlOf(ctx.tx)<{ awaiting: number; overdue: number; waiting: number }[]>`
      select count(*) filter (where status in ('open','reopened'))::int as awaiting, count(*) filter (where is_overdue)::int as overdue,
             count(*) filter (where status = 'waiting_on_requester')::int as waiting from support.tickets`;
    const privacy = (await staffCan(ctx.tx, 'privacy_requests:read')) ? await privacyWhere(ctx.tx, `status not in ('fulfilled','partially_fulfilled','refused','withdrawn')`, [], 50) : [];
    return ok({
      tickets: tickets.map(summary),
      counts: { awaitingStaff: counts[0]?.awaiting ?? 0, overdue: counts[0]?.overdue ?? 0, waitingOnRequester: counts[0]?.waiting ?? 0 },
      privacy: privacy.map((p) => ({ id: p.id, ref: p.ref, requestType: p.requestType, status: p.status, dueAt: p.dueAt })),
    });
  },
});

export const listTicketsLinkedToQuery = defineQuery(ListTicketsLinkedTo, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ targetId: string; ticketRef: string; status: string; routeKey: string }[]>`
      select l.target_id as "targetId", t.ref as "ticketRef", t.status, r.key as "routeKey"
        from support.ticket_links l join support.tickets t on t.id = l.ticket_id join support.contact_routes r on r.id = t.contact_route_id
       where l.removed_at is null and l.link_kind = ${input.linkKind} and l.target_id = any (${input.targetIds as string[]}::uuid[]) and support.can_read_ticket(t.id)`;
    return ok(rows.map((r) => ({ targetId: r.targetId, ticketRef: r.ticketRef, status: r.status as 'open', routeKey: r.routeKey })));
  },
});

void roleLabelOf;
void isAdvocateFor;
