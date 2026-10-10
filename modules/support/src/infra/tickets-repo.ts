/** SQL for tickets, messages, events, links, escalations and ratings (24 §2.2). Writes run as writer_support. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { Audience, ContactRoute, Priority, RedirectKind, Team } from '../domain/routes';
import type { ResolutionCode, TicketStatus } from '../domain/ticket';
import { iso } from './db';

export interface RouteRow {
  readonly id: string;
  readonly key: string;
  readonly audience: Audience;
  readonly alsoAudiences: Audience[];
  readonly labelKey: string;
  readonly slaClockCode: string | null;
  readonly priorityRequired: boolean;
  readonly defaultPriority: Priority | null;
  readonly defaultTeam: Team;
  readonly breachEscalationRole: string;
  readonly contextLinkKinds: string[];
  readonly redirectKind: RedirectKind;
  readonly aiAnswerAllowed: boolean;
  readonly allowsAal1Session: boolean;
  readonly visibleOnPageIds: string[];
  readonly sortOrder: number;
  readonly status: 'active' | 'retired';
}

const ROUTE_COLUMNS = `id, key, audience, also_audiences as "alsoAudiences", label_key as "labelKey", sla_clock_code as "slaClockCode",
  priority_required as "priorityRequired", default_priority as "defaultPriority", default_team as "defaultTeam",
  breach_escalation_role as "breachEscalationRole", context_link_kinds as "contextLinkKinds", redirect_kind as "redirectKind",
  ai_answer_allowed as "aiAnswerAllowed", allows_aal1_session as "allowsAal1Session", visible_on_page_ids as "visibleOnPageIds",
  sort_order as "sortOrder", status`;

export async function routeByKey(tx: DbTransaction, key: string): Promise<RouteRow | null> {
  const rows = await sqlOf(tx).unsafe<RouteRow[]>(`select ${ROUTE_COLUMNS} from support.contact_routes where key = $1`, [key]);
  return rows[0] ?? null;
}

export async function routeById(tx: DbTransaction, id: string): Promise<RouteRow | null> {
  const rows = await sqlOf(tx).unsafe<RouteRow[]>(`select ${ROUTE_COLUMNS} from support.contact_routes where id = $1`, [id]);
  return rows[0] ?? null;
}

export async function activeRoutes(tx: DbTransaction): Promise<RouteRow[]> {
  return sqlOf(tx).unsafe<RouteRow[]>(`select ${ROUTE_COLUMNS} from support.contact_routes where status = 'active' order by sort_order`);
}

/** Release sync (24 §3.6): upsert by key; routes no longer in code are retired. */
export async function upsertRoutes(w: DbTransaction, routes: readonly ContactRoute[], version: number): Promise<{ upserted: number; retired: number }> {
  const sql = sqlOf(w);
  for (const r of routes) {
    await sql`
      insert into support.contact_routes (key, audience, also_audiences, label_key, sla_clock_code, priority_required, default_priority,
        default_team, breach_escalation_role, context_link_kinds, redirect_kind, ai_answer_allowed, allows_aal1_session,
        visible_on_page_ids, sort_order, catalogue_version, status, synced_at)
      values (${r.key}, ${r.audience}, ${r.alsoAudiences as string[]}, ${r.labelKey}, ${r.slaClockCode}, ${r.priorityRequired}, ${r.defaultPriority},
        ${r.defaultTeam}, ${r.breachEscalationRole}, ${r.contextLinkKinds as string[]}, ${r.redirectKind}, ${r.aiAnswerAllowed}, ${r.allowsAal1Session},
        ${r.visibleOnPageIds as string[]}, ${r.sortOrder}, ${version}, 'active', now())
      on conflict (key) do update set audience = excluded.audience, also_audiences = excluded.also_audiences, label_key = excluded.label_key,
        sla_clock_code = excluded.sla_clock_code, priority_required = excluded.priority_required, default_priority = excluded.default_priority,
        default_team = excluded.default_team, breach_escalation_role = excluded.breach_escalation_role, context_link_kinds = excluded.context_link_kinds,
        redirect_kind = excluded.redirect_kind, ai_answer_allowed = excluded.ai_answer_allowed, allows_aal1_session = excluded.allows_aal1_session,
        visible_on_page_ids = excluded.visible_on_page_ids, sort_order = excluded.sort_order, catalogue_version = excluded.catalogue_version,
        status = 'active', synced_at = excluded.synced_at`;
  }
  const keys = routes.map((r) => r.key);
  const retired = await sql`update support.contact_routes set status = 'retired', synced_at = now() where status = 'active' and not (key = any (${keys}))`;
  return { upserted: routes.length, retired: retired.count };
}

export interface TicketRow {
  readonly id: string;
  readonly ref: string;
  readonly audience: Audience;
  readonly contactRouteId: string;
  readonly routeKey: string;
  /** The route's own `label_key` (`<page>.<group>.<name>`), which the catalogue resolves to the Topic label. */
  readonly labelKey: string;
  readonly originChannel: 'in_app' | 'public_form' | 'support_email' | 'system';
  readonly originPageId: string | null;
  readonly requesterUserId: string | null;
  readonly requesterPractitionerId: string | null;
  readonly requesterEmail: string | null;
  readonly requesterEmailSha256: string | null;
  readonly labOrgId: string | null;
  readonly projectId: string | null;
  readonly visibility: string;
  readonly subject: string;
  readonly priority: Priority | null;
  readonly slaTierClockCode: string | null;
  readonly status: TicketStatus;
  readonly assignedTeam: Team;
  readonly assigneeStaffId: string | null;
  readonly currentClockId: string | null;
  readonly replyDueAt: string | null;
  readonly clockRound: number;
  readonly firstHumanReplyAt: string | null;
  readonly isOverdue: boolean;
  readonly overdueEscalatedRole: string | null;
  readonly requesterUnreachable: boolean;
  readonly incidentId: string | null;
  readonly errorRefCode: string | null;
  readonly followUpOfTicketId: string | null;
  readonly resolutionNo: number;
  readonly resolutionCode: ResolutionCode | null;
  readonly resolvedAt: string | null;
  readonly reopenUntil: string | null;
  readonly reopenedCount: number;
  readonly lastRequesterMessageAt: string | null;
  readonly lastStaffMessageAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lockVersion: number;
}

const TICKET_COLUMNS = `t.id, t.ref, t.audience, t.contact_route_id as "contactRouteId", r.key as "routeKey", r.label_key as "labelKey", t.origin_channel as "originChannel",
  t.origin_page_id as "originPageId", t.requester_user_id as "requesterUserId", t.requester_practitioner_id as "requesterPractitionerId",
  t.requester_email as "requesterEmail", t.requester_email_sha256 as "requesterEmailSha256", t.lab_org_id as "labOrgId", t.project_id as "projectId",
  t.visibility, t.subject, t.priority, t.sla_tier_clock_code as "slaTierClockCode", t.status, t.assigned_team as "assignedTeam",
  t.assignee_staff_id as "assigneeStaffId", t.current_clock_id as "currentClockId", t.reply_due_at as "replyDueAt", t.clock_round as "clockRound",
  t.first_human_reply_at as "firstHumanReplyAt", t.is_overdue as "isOverdue", t.overdue_escalated_role as "overdueEscalatedRole",
  t.requester_unreachable as "requesterUnreachable", t.incident_id as "incidentId", t.error_ref_code as "errorRefCode",
  t.follow_up_of_ticket_id as "followUpOfTicketId", t.resolution_no as "resolutionNo", t.resolution_code as "resolutionCode",
  t.resolved_at as "resolvedAt", t.reopen_until as "reopenUntil", t.reopened_count as "reopenedCount",
  t.last_requester_message_at as "lastRequesterMessageAt", t.last_staff_message_at as "lastStaffMessageAt",
  t.created_at as "createdAt", t.updated_at as "updatedAt", t.lock_version as "lockVersion"`;

type RawTicket = Omit<TicketRow, 'replyDueAt' | 'firstHumanReplyAt' | 'resolvedAt' | 'reopenUntil' | 'lastRequesterMessageAt' | 'lastStaffMessageAt' | 'createdAt' | 'updatedAt'> & Record<'replyDueAt' | 'firstHumanReplyAt' | 'resolvedAt' | 'reopenUntil' | 'lastRequesterMessageAt' | 'lastStaffMessageAt' | 'createdAt' | 'updatedAt', Date | null>;

function toTicket(t: RawTicket): TicketRow {
  return {
    ...t,
    replyDueAt: iso(t.replyDueAt), firstHumanReplyAt: iso(t.firstHumanReplyAt), resolvedAt: iso(t.resolvedAt), reopenUntil: iso(t.reopenUntil),
    lastRequesterMessageAt: iso(t.lastRequesterMessageAt), lastStaffMessageAt: iso(t.lastStaffMessageAt), createdAt: iso(t.createdAt) as string, updatedAt: iso(t.updatedAt) as string,
  };
}

export async function ticketById(tx: DbTransaction, id: string, forUpdate = false): Promise<TicketRow | null> {
  const rows = await sqlOf(tx).unsafe<RawTicket[]>(`select ${TICKET_COLUMNS} from support.tickets t join support.contact_routes r on r.id = t.contact_route_id where t.id = $1${forUpdate ? ' for update of t' : ''}`, [id]);
  return rows[0] ? toTicket(rows[0]) : null;
}

export async function ticketByRef(tx: DbTransaction, ref: string): Promise<TicketRow | null> {
  const rows = await sqlOf(tx).unsafe<RawTicket[]>(`select ${TICKET_COLUMNS} from support.tickets t join support.contact_routes r on r.id = t.contact_route_id where t.ref = $1`, [ref.toUpperCase()]);
  return rows[0] ? toTicket(rows[0]) : null;
}

export async function ticketsWhere(tx: DbTransaction, where: string, params: unknown[], limit = 100): Promise<TicketRow[]> {
  const rows = await sqlOf(tx).unsafe<RawTicket[]>(`select ${TICKET_COLUMNS} from support.tickets t join support.contact_routes r on r.id = t.contact_route_id where ${where} order by t.updated_at desc limit ${Math.max(1, Math.min(500, limit))}`, params as never[]);
  return rows.map(toTicket);
}

export interface TicketInsert {
  readonly id: string;
  readonly ref: string;
  readonly audience: Audience;
  readonly contactRouteId: string;
  readonly originChannel: TicketRow['originChannel'];
  readonly originPageId: string | null;
  readonly requesterUserId: string | null;
  readonly requesterPractitionerId: string | null;
  readonly requesterEmail: string | null;
  readonly requesterEmailSha256: string | null;
  readonly labOrgId: string | null;
  readonly projectId: string | null;
  readonly visibility: string;
  readonly subject: string;
  readonly priority: Priority | null;
  readonly slaTierClockCode: string | null;
  readonly assignedTeam: Team;
  readonly currentClockId: string | null;
  readonly replyDueAt: string | null;
  readonly clockRound: number;
  readonly incidentId: string | null;
  readonly errorRefCode: string | null;
  readonly followUpOfTicketId: string | null;
  readonly aiAnswerViewed: boolean;
}

export async function insertTicket(w: DbTransaction, t: TicketInsert): Promise<void> {
  await sqlOf(w)`
    insert into support.tickets (id, ref, audience, contact_route_id, origin_channel, origin_page_id, requester_user_id, requester_practitioner_id,
      requester_email, requester_email_sha256, lab_org_id, project_id, visibility, subject, priority, sla_tier_clock_code, status, assigned_team,
      current_clock_id, reply_due_at, clock_round, incident_id, error_ref_code, follow_up_of_ticket_id, ai_answer_viewed, last_requester_message_at)
    values (${t.id}, ${t.ref}, ${t.audience}, ${t.contactRouteId}, ${t.originChannel}, ${t.originPageId}, ${t.requesterUserId}, ${t.requesterPractitionerId},
      ${t.requesterEmail}, ${t.requesterEmailSha256}, ${t.labOrgId}, ${t.projectId}, ${t.visibility}, ${t.subject}, ${t.priority}, ${t.slaTierClockCode}, 'open', ${t.assignedTeam},
      ${t.currentClockId}, ${t.replyDueAt}, ${t.clockRound}, ${t.incidentId}, ${t.errorRefCode}, ${t.followUpOfTicketId}, ${t.aiAnswerViewed}, now())`;
}

/** Column patch on a ticket (status moves are checked by the trigger). Returns false when the lock version moved. */
export async function updateTicket(w: DbTransaction, id: string, patch: Readonly<Record<string, unknown>>, expectedLockVersion?: number): Promise<boolean> {
  const entries = Object.entries(patch);
  if (entries.length === 0) return true;
  const sets = entries.map(([k], i) => `${k} = $${i + 2}`).join(', ');
  const params = [id, ...entries.map(([, v]) => v)];
  const lock = expectedLockVersion === undefined ? '' : ` and lock_version = $${params.length + 1}`;
  if (expectedLockVersion !== undefined) params.push(expectedLockVersion);
  const r = await sqlOf(w).unsafe(`update support.tickets set ${sets}, lock_version = lock_version + 1 where id = $1${lock}`, params as never[]);
  return r.count === 1;
}

export interface MessageInsert {
  readonly id: string;
  readonly ticketId: string;
  readonly authorKind: 'requester' | 'staff' | 'ai' | 'system';
  readonly authorUserId: string | null;
  readonly authorStaffId: string | null;
  readonly authorPublicLabel: string | null;
  readonly visibility: 'public' | 'internal_note';
  readonly body: string;
  readonly bodySha256: string;
  readonly aiAssisted: boolean;
  readonly aiAnswerId: string | null;
  readonly stopsClock: boolean;
  readonly attachmentFileIds: readonly string[];
  readonly source: 'app' | 'email_reply' | 'support_email' | 'system';
  readonly inboundMessageId: string | null;
  readonly emailMessageKeySha256: string | null;
  readonly recordedBy: string | null;
}

export async function insertMessage(w: DbTransaction, m: MessageInsert): Promise<{ id: string; seq: number }> {
  const rows = await sqlOf(w)<{ id: string; seq: number }[]>`
    insert into support.ticket_messages (id, ticket_id, seq, author_kind, author_user_id, author_staff_id, author_public_label, visibility, body, body_sha256,
      ai_assisted, ai_answer_id, stops_clock, attachment_file_ids, source, inbound_message_id, email_message_key_sha256, recorded_by)
    values (${m.id}, ${m.ticketId}, 0, ${m.authorKind}, ${m.authorUserId}, ${m.authorStaffId}, ${m.authorPublicLabel}, ${m.visibility}, ${m.body}, ${m.bodySha256},
      ${m.aiAssisted}, ${m.aiAnswerId}, ${m.stopsClock}, ${m.attachmentFileIds as string[]}, ${m.source}, ${m.inboundMessageId}, ${m.emailMessageKeySha256}, ${m.recordedBy})
    returning id, seq`;
  return rows[0] as { id: string; seq: number };
}

export async function messageExistsByEmailKey(tx: DbTransaction, key: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from support.ticket_messages where email_message_key_sha256 = ${key} limit 1`;
  return rows.length > 0;
}

export async function messageExistsByInbound(tx: DbTransaction, inboundMessageId: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from support.ticket_messages where inbound_message_id = ${inboundMessageId} limit 1`;
  return rows.length > 0;
}

export interface MessageView {
  readonly id: string;
  readonly seq: number;
  readonly authorKind: 'requester' | 'staff' | 'ai' | 'system';
  readonly authorPublicLabel: string | null;
  readonly visibility: 'public' | 'internal_note';
  readonly body: string | null;
  readonly aiAssisted: boolean;
  readonly source: string;
  readonly recordedAt: string;
}

export async function messagesOf(tx: DbTransaction, ticketId: string, includeInternal: boolean): Promise<MessageView[]> {
  const rows = await sqlOf(tx)<(Omit<MessageView, 'recordedAt'> & { recordedAt: Date })[]>`
    select id, seq, author_kind as "authorKind", author_public_label as "authorPublicLabel", visibility, body, ai_assisted as "aiAssisted",
           source, recorded_at as "recordedAt"
      from support.ticket_messages where ticket_id = ${ticketId} and (${includeInternal} or visibility = 'public') order by seq`;
  return rows.map((m) => ({ ...m, recordedAt: iso(m.recordedAt) as string }));
}

export async function lastPublicAuthor(tx: DbTransaction, ticketId: string): Promise<'requester' | 'staff' | 'ai' | 'system' | null> {
  const rows = await sqlOf(tx)<{ a: 'requester' | 'staff' | 'ai' | 'system' }[]>`
    select author_kind as a from support.ticket_messages where ticket_id = ${ticketId} and visibility = 'public' and author_kind <> 'system' order by seq desc limit 1`;
  return rows[0]?.a ?? null;
}

export interface EventInsert {
  readonly ticketId: string;
  readonly eventType: string;
  readonly fromStatus?: string | null;
  readonly toStatus?: string | null;
  readonly clockId?: string | null;
  readonly clockRound?: number | null;
  readonly detail?: Record<string, unknown>;
  readonly actorKind: string;
  readonly actorId: string | null;
}

export async function insertEvent(w: DbTransaction, e: EventInsert): Promise<void> {
  const sql = sqlOf(w);
  await sql`
    insert into support.ticket_events (ticket_id, event_type, from_status, to_status, clock_id, clock_round, detail, actor_kind, actor_id, recorded_by)
    values (${e.ticketId}, ${e.eventType}, ${e.fromStatus ?? null}, ${e.toStatus ?? null}, ${e.clockId ?? null}, ${e.clockRound ?? null},
            ${sql.json((e.detail ?? {}) as never)}, ${e.actorKind}, ${e.actorId}, ${e.actorId})`;
}

export async function eventsOf(tx: DbTransaction, ticketId: string): Promise<{ eventType: string; fromStatus: string | null; toStatus: string | null; detail: Record<string, unknown>; recordedAt: string }[]> {
  const rows = await sqlOf(tx)<{ eventType: string; fromStatus: string | null; toStatus: string | null; detail: Record<string, unknown>; recordedAt: Date }[]>`
    select event_type as "eventType", from_status as "fromStatus", to_status as "toStatus", detail, recorded_at as "recordedAt"
      from support.ticket_events where ticket_id = ${ticketId} order by recorded_at, id`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string }));
}

export async function ticketByThreadKey(tx: DbTransaction, threadKey: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select ticket_id as id from support.ticket_events where event_type = 'opened' and detail ->> 'thread_key' = ${threadKey} order by recorded_at desc limit 1`;
  return rows[0]?.id ?? null;
}

export interface LinkInsert {
  readonly ticketId: string;
  readonly linkKind: string;
  readonly targetId: string | null;
  readonly targetRef: string | null;
  readonly targetLabOrgId: string | null;
  readonly addedByKind: 'requester' | 'staff' | 'system';
  readonly isRequesterVisible: boolean;
  readonly createdBy: string | null;
}

export async function insertLink(w: DbTransaction, l: LinkInsert): Promise<string | null> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into support.ticket_links (ticket_id, link_kind, target_id, target_ref, target_lab_org_id, added_by_kind, is_requester_visible, created_by)
    values (${l.ticketId}, ${l.linkKind}, ${l.targetId}, ${l.targetRef}, ${l.targetLabOrgId}, ${l.addedByKind}, ${l.isRequesterVisible}, ${l.createdBy})
    on conflict do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function removeLink(w: DbTransaction, ticketId: string, linkKind: string, target: string): Promise<boolean> {
  const r = await sqlOf(w)`update support.ticket_links set removed_at = now()
    where ticket_id = ${ticketId} and link_kind = ${linkKind} and coalesce(target_id::text, target_ref) = ${target} and removed_at is null`;
  return r.count === 1;
}

export async function linksOf(tx: DbTransaction, ticketId: string, staff: boolean): Promise<{ linkKind: string; targetId: string | null; targetRef: string | null; isRequesterVisible: boolean }[]> {
  return sqlOf(tx)<{ linkKind: string; targetId: string | null; targetRef: string | null; isRequesterVisible: boolean }[]>`
    select link_kind as "linkKind", target_id as "targetId", target_ref as "targetRef", is_requester_visible as "isRequesterVisible"
      from support.ticket_links where ticket_id = ${ticketId} and removed_at is null and (${staff} or is_requester_visible) order by created_at`;
}

export interface EscalationRow {
  readonly id: string;
  readonly ticketId: string;
  readonly targetKind: string;
  readonly targetModule: string;
  readonly handoffState: 'handed_off' | 'linked' | 'declined_by_requester' | 'withdrawn';
  readonly resultRef: string | null;
  readonly resultId: string | null;
  readonly requesterLabelKey: string;
  readonly isRequesterVisible: boolean;
  readonly supersedesId: string | null;
  readonly recordedAt: string;
}

/** Current state of each escalation chain (the newest row that no other row supersedes). */
export async function currentEscalations(tx: DbTransaction, ticketId: string): Promise<EscalationRow[]> {
  const rows = await sqlOf(tx)<(Omit<EscalationRow, 'recordedAt'> & { recordedAt: Date })[]>`
    select e.id, e.ticket_id as "ticketId", e.target_kind as "targetKind", e.target_module as "targetModule", e.handoff_state as "handoffState",
           e.result_ref as "resultRef", e.result_id as "resultId", e.requester_label_key as "requesterLabelKey", e.is_requester_visible as "isRequesterVisible",
           e.supersedes_id as "supersedesId", e.recorded_at as "recordedAt"
      from support.ticket_escalations e
     where e.ticket_id = ${ticketId} and not exists (select 1 from support.ticket_escalations x where x.supersedes_id = e.id)
     order by e.recorded_at`;
  return rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt) as string }));
}

export async function escalationById(tx: DbTransaction, id: string): Promise<EscalationRow | null> {
  const rows = await sqlOf(tx)<{ ticketId: string }[]>`select ticket_id as "ticketId" from support.ticket_escalations where id = ${id}`;
  const t = rows[0];
  if (!t) return null;
  return (await currentEscalations(tx, t.ticketId)).find((e) => e.id === id || e.supersedesId === id) ?? null;
}

export async function insertEscalation(w: DbTransaction, e: { ticketId: string; targetKind: string; targetModule: string; handoffState: EscalationRow['handoffState']; resultRef: string | null; resultId: string | null; requesterLabelKey: string; isRequesterVisible: boolean; supersedesId: string | null; actorKind: string; actorId: string | null }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into support.ticket_escalations (ticket_id, target_kind, target_module, handoff_state, result_ref, result_id, requester_label_key,
      is_requester_visible, supersedes_id, actor_kind, actor_id, recorded_by)
    values (${e.ticketId}, ${e.targetKind}, ${e.targetModule}, ${e.handoffState}, ${e.resultRef}, ${e.resultId}, ${e.requesterLabelKey},
      ${e.isRequesterVisible}, ${e.supersedesId}, ${e.actorKind}, ${e.actorId}, ${e.actorId}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function insertRating(w: DbTransaction, r: { ticketId: string; resolutionNo: number; score: number; comment: string | null; ratedBy: string }): Promise<boolean> {
  const rows = await sqlOf(w)`
    insert into support.ticket_ratings (ticket_id, resolution_no, score, comment, rated_by_user_id, recorded_by)
    values (${r.ticketId}, ${r.resolutionNo}, ${r.score}, ${r.comment}, ${r.ratedBy}, ${r.ratedBy})
    on conflict do nothing returning id`;
  return rows.length === 1;
}

export async function ratingOf(tx: DbTransaction, ticketId: string, resolutionNo: number): Promise<number | null> {
  const rows = await sqlOf(tx)<{ score: number }[]>`select score from support.ticket_ratings where ticket_id = ${ticketId} and resolution_no = ${resolutionNo}`;
  return rows[0]?.score ?? null;
}

export async function openTicketsOf(tx: DbTransaction, userId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from support.tickets where requester_user_id = ${userId} and status <> 'resolved'`;
  return rows[0]?.n ?? 0;
}

export async function visitorTicketsToday(tx: DbTransaction, emailSha256: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from support.tickets where requester_email_sha256 = ${emailSha256} and created_at > now() - interval '1 day'`;
  return rows[0]?.n ?? 0;
}

export async function openSystemTicketWithKey(tx: DbTransaction, dedupeKey: string): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select t.id from support.tickets t join support.ticket_events e on e.ticket_id = t.id and e.event_type = 'opened'
     where t.origin_channel = 'system' and t.status <> 'resolved' and e.detail ->> 'dedupe_key' = ${dedupeKey} limit 1`;
  return rows[0]?.id ?? null;
}
