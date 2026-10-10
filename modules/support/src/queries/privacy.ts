/** Privacy, advocate, lab-support, health and export queries (24 §5.2). */
import { sqlOf } from '@pantheons/db';
import { defineQuery, ok } from '@pantheons/kernel';
import { ExportPractitionerData, GetAdvocate, GetLabSupport, GetPrivacyRequest, GetSupportHealth, ListPrivacyRequests } from '@pantheons/contracts/support';
import { CLOCK_TARGET_PARAMETER } from '../domain/routes';
import { staffCan } from '../infra/authz';
import { privacyByRef, privacyById, privacyEventsOf, privacyWhere } from '../infra/privacy-repo';
import { advocateFor, membersOf, teamOf } from '../infra/teams-repo';
import { ticketByRef } from '../infra/tickets-repo';
import { readNumber } from '../infra/parameters';

export const listPrivacyRequestsQuery = defineQuery(ListPrivacyRequests, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const staff = ctx.actor.kind === 'staff' && (await staffCan(ctx.tx, 'privacy_requests:read'));
    const openClause = input.status === 'open' ? `status not in ('fulfilled','partially_fulfilled','refused','withdrawn')` : input.status === 'closed' ? `closed_at is not null` : 'true';
    const scope = staff ? openClause : `requester_user_id = app.uid() and (${openClause})`;
    const rows = await privacyWhere(ctx.tx, scope, [], input.limit);
    return ok({ requests: rows.map((p) => ({ id: p.id, ref: p.ref, requestType: p.requestType, regime: p.regime, status: p.status, receivedAt: p.receivedAt, dueAt: p.dueAt, identityStatus: p.identityStatus, extensionReasonCode: p.extensionReasonCode, decisionRecordId: p.decisionRecordId, ticketRef: null, closedAt: p.closedAt })) });
  },
});

export const getPrivacyRequestQuery = defineQuery(GetPrivacyRequest, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    void input;
    const pr = input.privacyRequestId ? await privacyById(ctx.tx, input.privacyRequestId) : input.ref ? await privacyByRef(ctx.tx, input.ref) : null;
    if (pr === null) return ok(null);
    const isOwner = pr.requesterUserId !== null && pr.requesterUserId === ctx.actor.userId;
    const isStaff = ctx.actor.kind === 'staff' && (await staffCan(ctx.tx, 'privacy_requests:read'));
    if (!isOwner && !isStaff) return ok(null);
    const ticketRef = pr.ticketId ? (await ticketByRef(ctx.tx, '')) : null;
    void ticketRef;
    const timeline = await privacyEventsOf(ctx.tx, pr.id, !isStaff);
    return ok({ id: pr.id, ref: pr.ref, requestType: pr.requestType, regime: pr.regime, status: pr.status, receivedAt: pr.receivedAt, dueAt: pr.dueAt, identityStatus: pr.identityStatus, extensionReasonCode: pr.extensionReasonCode, decisionRecordId: pr.decisionRecordId, ticketRef: null, closedAt: pr.closedAt, timeline, description: isStaff ? pr.description : null, dataCategories: pr.dataCategories, requesterKind: pr.requesterKind, fulfilmentRefs: pr.fulfilmentRefs });
  },
});

export const getAdvocateQuery = defineQuery(GetAdvocate, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const a = await advocateFor(ctx.tx, input.practitionerId);
    return ok(a ? { staffMemberId: a.advocateStaffMemberId, firstName: null, sinceAt: a.sinceAt, scope: a.scope } : null);
  },
});

export const getLabSupportQuery = defineQuery(GetLabSupport, {
  authorize: (actor) => actor.kind === 'lab_member' || actor.kind === 'staff',
  handler: async (ctx) => {
    const labOrgId = ctx.actor.kind === 'lab_member' ? (ctx.actor.labOrgId as string) : null;
    if (labOrgId === null) return ok({ team: [], targets: [], tickets: [], categories: [], sharedChannel: { kind: 'none', label: null } });
    const team = await teamOf(ctx.tx, labOrgId);
    const members = await membersOf(ctx.tx, labOrgId, true);
    const now = new Date(ctx.now);
    const cards = members.filter((m) => !m.isDeputy).map((m) => {
      const awayNow = m.awayFromOn !== null && m.awayUntilOn !== null && ctx.now.slice(0, 10) >= m.awayFromOn && ctx.now.slice(0, 10) <= m.awayUntilOn;
      const cover = awayNow ? members.find((d) => d.isDeputy && d.deputyForMemberId === m.id) : undefined;
      const active = cover ?? m;
      const available = active.workingDays.includes(((now.getUTCDay() + 6) % 7) + 1);
      return { slot: m.slot, memberKind: active.memberKind, displayName: active.memberKind === 'practitioner' ? 'Research liaison' : 'Account team', availableNow: available, hours: `${active.hoursStart}–${active.hoursEnd}`, timeZone: active.timeZone, preferredChannel: active.preferredChannel, bookingUrl: active.bookingUrl, isDeputyCover: cover !== undefined };
    });
    const targets = [];
    for (const p of ['p1', 'p2', 'p3', 'p4'] as const) {
      const code = `SLA-SUPPORT-LAB-${p.toUpperCase()}`;
      const key = CLOCK_TARGET_PARAMETER[code];
      const n = key ? await readNumber(ctx, key) : { ok: false as const };
      const oohText = p === 'p1' ? (await readText(ctx, 'support.lab_p1_out_of_hours_target')) : null;
      targets.push({ priority: p, value: n.ok ? n.value : null, unit: p === 'p1' ? 'hours' : 'business_hours', outOfHoursText: oohText });
    }
    const { ticketsWhere } = await import('../infra/tickets-repo');
    const tickets = await ticketsWhere(ctx.tx, `t.lab_org_id = $1 and support.can_read_ticket(t.id)`, [labOrgId], 50);
    const { activeRoutes } = await import('../infra/tickets-repo');
    const categories = (await activeRoutes(ctx.tx)).filter((r) => r.audience === 'lab').map((r) => ({ key: r.key, labelKey: r.labelKey, redirectKind: r.redirectKind }));
    return ok({
      team: cards, targets, categories,
      tickets: tickets.map((t) => ({ id: t.id, ref: t.ref, routeKey: t.routeKey, labelKey: t.routeKey, subject: t.subject, status: t.status, priority: t.priority, replyDueAt: t.replyDueAt, isOverdue: t.isOverdue, overdueEscalatedRole: t.overdueEscalatedRole, updatedAt: t.updatedAt, createdAt: t.createdAt, audience: t.audience, assignedTeam: t.assignedTeam, assigneeStaffId: t.assigneeStaffId, requesterLabel: 'Lab member' })),
      sharedChannel: { kind: team?.sharedChannelKind ?? 'none', label: team?.sharedChannelLabel ?? null },
    });
  },
});

async function readText(ctx: Parameters<Parameters<typeof defineQuery>[1]['handler']>[0], key: string): Promise<string | null> {
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  return r.ok && typeof r.value.value === 'string' ? r.value.value : null;
}

export const getSupportHealthQuery = defineQuery(GetSupportHealth, {
  authorize: (actor) => actor.kind === 'staff',
  handler: async (ctx) => {
    if (!(await staffCan(ctx.tx, 'support:read'))) return ok({ byRoute: [], ai: { generated: 0, helpful: 0, sentAnyway: 0 }, ratings: { count: 0, average: null }, reopenRateBps: null, unexplainedBreaches: 0 });
    // The view is `security_invoker` and 20261010600000 grants it to `authenticated`, so this read runs under the
    // caller's own policies on support.ticket_events/tickets/contact_routes and platform.sla_clocks: the figures
    // are this staff member's masked queue. Before that grant the view was app_system only and A-31 answered 500.
    const byRoute = await sqlOf(ctx.tx)<{ routeKey: string; firstReplies: number; met: number; missed: number }[]>`
      select route_key as "routeKey", count(*) filter (where clock_round = 1)::int as "firstReplies", count(*) filter (where outcome = 'met')::int as met, count(*) filter (where outcome = 'missed')::int as missed
        from support.rv_ticket_first_reply group by route_key`;
    const ai = await sqlOf(ctx.tx)<{ generated: number; helpful: number; sentAnyway: number }[]>`select count(*) filter (where status = 'generated')::int as generated, count(*) filter (where was_helpful)::int as helpful, count(*) filter (where sent_anyway)::int as "sentAnyway" from support.ai_answers`;
    const ratings = await sqlOf(ctx.tx)<{ count: number; average: number | null }[]>`select count(*)::int as count, avg(score)::float as average from support.ticket_ratings`;
    const breaches = await sqlOf(ctx.tx)<{ n: number }[]>`select count(*)::int as n from platform.sla_clocks where owner_module = 'support' and breached_at is not null and breach_explanation_code is null`;
    return ok({ byRoute, ai: ai[0] ?? { generated: 0, helpful: 0, sentAnyway: 0 }, ratings: { count: ratings[0]?.count ?? 0, average: ratings[0]?.average ?? null }, reopenRateBps: null, unexplainedBreaches: breaches[0]?.n ?? 0 });
  },
});

export const exportPractitionerDataQuery = defineQuery(ExportPractitionerData, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const sql = sqlOf(ctx.tx);
    const tickets = await sql<Record<string, unknown>[]>`select t.ref, r.key as route_key, t.status, t.created_at from support.tickets t join support.contact_routes r on r.id = t.contact_route_id where t.requester_practitioner_id = ${input.practitionerId} order by t.created_at`;
    const privacy = await sql<Record<string, unknown>[]>`select ref, request_type, status, received_at from support.privacy_requests where subject_practitioner_id = ${input.practitionerId} order by received_at`;
    return ok({ module: 'support' as const, parts: { tickets: tickets.map((t) => ({ ...t })), privacy_requests: privacy.map((p) => ({ ...p })) } });
  },
});
