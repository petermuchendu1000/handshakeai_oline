/** SQL for messages, bodies, deliveries and in-app notifications (22 §2.2, §3.2, §3.3). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { Channel, InAppGroup, PriorityClass } from '../domain/catalogue';
import type { RenderedFactRow } from '../domain/render';

export interface BodyInsert {
  readonly bodySha256: string;
  readonly subject: string | null;
  readonly preheader: string | null;
  readonly textBody: string;
  readonly htmlBody: string | null;
  readonly facts: readonly RenderedFactRow[];
  readonly factsAsOf: string;
  readonly renderedAt: string;
}

/** Bodies are shared by hash (uq body_sha256); an identical rendering reuses the row. */
export async function insertBody(w: DbTransaction, b: BodyInsert): Promise<string> {
  const sql = sqlOf(w);
  const inserted = await sql<{ id: string }[]>`
    insert into comms.message_bodies (body_sha256, subject, preheader, text_body, html_body, facts, facts_as_of, rendered_at)
    values (${b.bodySha256}, ${b.subject}, ${b.preheader}, ${b.textBody}, ${b.htmlBody}, ${sql.json(b.facts as never)}, ${b.factsAsOf}, ${b.renderedAt})
    on conflict (body_sha256) do nothing returning id`;
  if (inserted[0]) return inserted[0].id;
  const existing = await sql<{ id: string }[]>`select id from comms.message_bodies where body_sha256 = ${b.bodySha256}`;
  return (existing[0] as { id: string }).id;
}

export interface MessageInsert {
  readonly notificationTypeId: string;
  readonly templateVersionId: string;
  readonly channel: Channel;
  readonly priorityClass: PriorityClass;
  readonly recipientUserId: string | null;
  readonly recipientKind: 'practitioner' | 'lab_member' | 'staff' | 'visitor';
  readonly recipientPractitionerId: string | null;
  readonly recipientLabOrgId: string | null;
  readonly contactPointId: string | null;
  readonly toAddressSha256: string | null;
  readonly locale: string;
  readonly timeZone: string;
  readonly triggeringEventId: string | null;
  readonly triggeringEventType: string | null;
  readonly subjectType: string | null;
  readonly subjectId: string | null;
  readonly decisionRecordId: string | null;
  readonly dedupeKey: string;
  readonly targetRoute: string | null;
  readonly bodyId: string;
  readonly status: 'queued' | 'suppressed' | 'delivered' | 'sent';
  readonly statusReason: string | null;
  readonly scheduledFor: string | null;
  readonly provider: 'resend' | 'internal' | null;
  readonly providerMessageId?: string | null;
  readonly sentAt?: string | null;
}

/** Insert one message; `null` when the (recipient, channel, dedupe_key) row exists already (COM-6). */
export async function insertMessage(w: DbTransaction, m: MessageInsert): Promise<{ id: string; ref: string } | null> {
  const rows = await sqlOf(w)<{ id: string; ref: string }[]>`
    insert into comms.messages (notification_type_id, template_version_id, channel, priority_class, recipient_user_id, recipient_kind,
      recipient_practitioner_id, recipient_lab_org_id, contact_point_id, to_address_sha256, locale, time_zone, triggering_event_id,
      triggering_event_type, subject_type, subject_id, decision_record_id, dedupe_key, target_route, body_id, status, status_reason,
      scheduled_for, provider, provider_message_id, sent_at, delivered_at)
    values (${m.notificationTypeId}, ${m.templateVersionId}, ${m.channel}, ${m.priorityClass}, ${m.recipientUserId}, ${m.recipientKind},
      ${m.recipientPractitionerId}, ${m.recipientLabOrgId}, ${m.contactPointId}, ${m.toAddressSha256}, ${m.locale}, ${m.timeZone},
      ${m.triggeringEventId}, ${m.triggeringEventType}, ${m.subjectType}, ${m.subjectId}, ${m.decisionRecordId}, ${m.dedupeKey},
      ${m.targetRoute}, ${m.bodyId}, ${m.status}, ${m.statusReason}, ${m.scheduledFor}, ${m.provider}, ${m.providerMessageId ?? null},
      ${m.sentAt ?? null}, case when ${m.status === 'delivered'} then now() else null end)
    on conflict (recipient_user_id, channel, dedupe_key) do nothing
    returning id, ref`;
  return rows[0] ?? null;
}

/** Visitor messages have no recipient user, so the unique index never fires; dedupe on the address hash instead. */
export async function visitorMessageExists(tx: DbTransaction, toAddressSha256: string, dedupeKey: string): Promise<boolean> {
  const rows = await sqlOf(tx)`select 1 from comms.messages where recipient_user_id is null and to_address_sha256 = ${toAddressSha256} and dedupe_key = ${dedupeKey}`;
  return rows.length > 0;
}

/** Same dedupe family inside the type's window (22 §2.2 `dedupe_window_seconds`). */
export async function recentlySent(tx: DbTransaction, typeId: string, recipientUserId: string, channel: Channel, sinceIso: string, family: string): Promise<boolean> {
  const rows = await sqlOf(tx)`
    select 1 from comms.messages where notification_type_id = ${typeId} and recipient_user_id = ${recipientUserId} and channel = ${channel}
       and created_at >= ${sinceIso} and (dedupe_key = ${family} or dedupe_key like ${family + ':%'}) limit 1`;
  return rows.length > 0;
}

export interface InAppInsert {
  readonly messageId: string;
  readonly recipientUserId: string;
  readonly audienceHost: 'app' | 'labs' | 'ops';
  readonly inAppGroup: InAppGroup;
  readonly title: string;
  readonly summary: string | null;
  readonly targetRoute: string;
  readonly tone: 'standing' | 'notice' | 'review' | 'restricted' | 'neutral';
  readonly resolveKey: string | null;
}

export async function insertInApp(w: DbTransaction, n: InAppInsert): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into comms.in_app_notifications (message_id, recipient_user_id, audience_host, in_app_group, title, summary, target_route, tone, resolve_key)
    values (${n.messageId}, ${n.recipientUserId}, ${n.audienceHost}, ${n.inAppGroup}, ${n.title}, ${n.summary}, ${n.targetRoute}, ${n.tone}, ${n.resolveKey})
    returning id`;
  return (rows[0] as { id: string }).id;
}

/** Resolve open items by key (22 §3.3); returns the resolved notification ids. */
export async function resolveByKey(w: DbTransaction, resolveKey: string, eventId: string | null): Promise<{ id: string; recipientUserId: string }[]> {
  return sqlOf(w)<{ id: string; recipientUserId: string }[]>`
    update comms.in_app_notifications set status = 'resolved', resolved_at = now(), resolved_by_event_id = ${eventId}
     where resolve_key = ${resolveKey} and status in ('unread','read')
    returning id, recipient_user_id as "recipientUserId"`;
}

export async function resolveById(w: DbTransaction, id: string, recipientUserId: string): Promise<{ resolveKey: string | null } | null> {
  const rows = await sqlOf(w)<{ resolveKey: string | null }[]>`
    update comms.in_app_notifications set status = 'resolved', resolved_at = now()
     where id = ${id} and recipient_user_id = ${recipientUserId} and status in ('unread','read') returning resolve_key as "resolveKey"`;
  return rows[0] ?? null;
}

export async function withdrawByKey(w: DbTransaction, resolveKey: string, reason: 'target_deleted' | 'superseded' | 'recipient_role_removed'): Promise<number> {
  const r = await sqlOf(w)`update comms.in_app_notifications set status = 'withdrawn', withdrawn_reason = ${reason}
                           where resolve_key = ${resolveKey} and status in ('unread','read')`;
  return r.count;
}

export async function markRead(w: DbTransaction, id: string, userId: string): Promise<'read' | 'already' | 'missing'> {
  const sql = sqlOf(w);
  const r = await sql`update comms.in_app_notifications set status = 'read', read_at = now() where id = ${id} and recipient_user_id = ${userId} and status = 'unread'`;
  if (r.count === 1) return 'read';
  const exists = await sql`select 1 from comms.in_app_notifications where id = ${id} and recipient_user_id = ${userId}`;
  return exists.length > 0 ? 'already' : 'missing';
}

/** MarkAllNotificationsRead: every unread item of the host except action-needed ones (COM-10). */
export async function markAllRead(w: DbTransaction, userId: string, host: 'app' | 'labs' | 'ops', group: InAppGroup | null): Promise<number> {
  const r = await sqlOf(w)`
    update comms.in_app_notifications set status = 'read', read_at = now()
     where recipient_user_id = ${userId} and audience_host = ${host} and status = 'unread' and in_app_group <> 'action_needed'
       and (${group}::text is null or in_app_group = ${group})`;
  return r.count;
}

export interface NotificationView {
  readonly id: string;
  readonly messageRef: string;
  readonly typeKey: string;
  readonly inAppGroup: InAppGroup;
  readonly title: string;
  readonly summary: string | null;
  readonly targetRoute: string;
  readonly tone: string;
  readonly status: 'unread' | 'read' | 'resolved' | 'withdrawn';
  readonly withdrawnReason: string | null;
  readonly isActionNeeded: boolean;
  readonly createdAt: Date;
  readonly readAt: Date | null;
  readonly resolvedAt: Date | null;
}

/** E-55 list as the owner (RLS: in_app_notifications__select__owner). */
export async function listNotifications(tx: DbTransaction, host: 'app' | 'labs' | 'ops', limit: number): Promise<NotificationView[]> {
  return sqlOf(tx)<NotificationView[]>`
    select n.id, m.ref as "messageRef", nt.key as "typeKey", n.in_app_group as "inAppGroup", n.title, n.summary, n.target_route as "targetRoute",
           n.tone, n.status, n.withdrawn_reason as "withdrawnReason", nt.is_action_needed as "isActionNeeded", n.created_at as "createdAt",
           n.read_at as "readAt", n.resolved_at as "resolvedAt"
      from comms.in_app_notifications n
      join comms.messages m on m.id = n.message_id
      join comms.notification_types nt on nt.id = m.notification_type_id
     where n.audience_host = ${host} and n.recipient_user_id = (select app.uid())
     order by (n.in_app_group = 'action_needed' and n.status in ('unread','read')) desc, n.created_at desc
     limit ${limit}`;
}

export interface QueuedMessage {
  readonly id: string;
  readonly ref: string;
  readonly typeKey: string;
  readonly typeId: string;
  readonly category: string;
  readonly channel: Channel;
  readonly priorityClass: PriorityClass;
  readonly recipientUserId: string | null;
  readonly recipientKind: 'practitioner' | 'lab_member' | 'staff' | 'visitor';
  readonly recipientLabOrgId: string | null;
  readonly toAddressSha256: string | null;
  readonly contactPointId: string | null;
  readonly timeZone: string;
  readonly locale: string;
  readonly respectsQuietHours: boolean;
  readonly digestible: boolean;
  readonly commitments: string[];
  readonly attemptCount: number;
  readonly status: string;
  readonly statusReason: string | null;
  readonly subject: string | null;
  readonly preheader: string | null;
  readonly textBody: string;
  readonly htmlBody: string | null;
  readonly dedupeKey: string;
  readonly subjectType: string | null;
  readonly subjectId: string | null;
  readonly createdAt: Date;
  readonly scheduledFor: Date | null;
  readonly sentAt: Date | null;
  readonly providerMessageId: string | null;
  readonly decisionRecordId: string | null;
}

const QUEUED_COLUMNS = `m.id, m.ref, nt.key as "typeKey", nt.id as "typeId", nt.category, m.channel, m.priority_class as "priorityClass",
  m.recipient_user_id as "recipientUserId", m.recipient_kind as "recipientKind", m.recipient_lab_org_id as "recipientLabOrgId",
  m.to_address_sha256 as "toAddressSha256", m.contact_point_id as "contactPointId", m.time_zone as "timeZone", m.locale,
  nt.respects_quiet_hours as "respectsQuietHours", nt.digestible, nt.commitments, m.attempt_count as "attemptCount", m.status,
  m.status_reason as "statusReason", b.subject, b.preheader, b.text_body as "textBody", b.html_body as "htmlBody",
  m.dedupe_key as "dedupeKey", m.subject_type as "subjectType", m.subject_id as "subjectId", m.created_at as "createdAt",
  m.scheduled_for as "scheduledFor", m.sent_at as "sentAt", m.provider_message_id as "providerMessageId",
  m.decision_record_id as "decisionRecordId"`;

/** Email messages due for delivery (22 §4.3), oldest and highest class first. */
export async function dueEmailMessages(tx: DbTransaction, limit: number): Promise<QueuedMessage[]> {
  return sqlOf(tx).unsafe<QueuedMessage[]>(
    `select ${QUEUED_COLUMNS} from comms.messages m
       join comms.notification_types nt on nt.id = m.notification_type_id
       left join comms.message_bodies b on b.id = m.body_id
      where m.channel = 'email' and m.status = 'queued' and (m.scheduled_for is null or m.scheduled_for <= now())
      order by m.priority_class, m.created_at
      limit $1
      for update of m skip locked`,
    [limit],
  );
}

export async function messageById(tx: DbTransaction, id: string): Promise<QueuedMessage | null> {
  const rows = await sqlOf(tx).unsafe<QueuedMessage[]>(
    `select ${QUEUED_COLUMNS} from comms.messages m join comms.notification_types nt on nt.id = m.notification_type_id
       left join comms.message_bodies b on b.id = m.body_id where m.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function messageByProviderId(tx: DbTransaction, providerMessageId: string): Promise<QueuedMessage | null> {
  const rows = await sqlOf(tx).unsafe<QueuedMessage[]>(
    `select ${QUEUED_COLUMNS} from comms.messages m join comms.notification_types nt on nt.id = m.notification_type_id
       left join comms.message_bodies b on b.id = m.body_id where m.provider_message_id = $1`,
    [providerMessageId],
  );
  return rows[0] ?? null;
}

export async function setStatus(
  w: DbTransaction,
  id: string,
  from: readonly string[],
  to: string,
  extra: { reason?: string | null; scheduledFor?: string | null; attemptCountDelta?: number; providerMessageId?: string | null; toAddressSha256?: string | null; contactPointId?: string | null; sent?: boolean; delivered?: boolean; provider?: string | null; digestMessageId?: string | null } = {},
): Promise<boolean> {
  const r = await sqlOf(w)`
    update comms.messages set status = ${to},
      status_reason = coalesce(${extra.reason ?? null}, case when ${to} in ('deferred','suppressed','cancelled') then status_reason else null end),
      scheduled_for = case when ${extra.scheduledFor !== undefined} then ${extra.scheduledFor ?? null}::timestamptz else scheduled_for end,
      attempt_count = attempt_count + ${extra.attemptCountDelta ?? 0},
      provider_message_id = coalesce(${extra.providerMessageId ?? null}, provider_message_id),
      to_address_sha256 = coalesce(${extra.toAddressSha256 ?? null}, to_address_sha256),
      contact_point_id = coalesce(${extra.contactPointId ?? null}::uuid, contact_point_id),
      provider = coalesce(${extra.provider ?? null}, provider),
      digest_message_id = coalesce(${extra.digestMessageId ?? null}::uuid, digest_message_id),
      sent_at = case when ${extra.sent ?? false} then coalesce(sent_at, now()) else sent_at end,
      delivered_at = case when ${extra.delivered ?? false} then coalesce(delivered_at, now()) else delivered_at end
     where id = ${id} and status = any (${from as string[]})`;
  return r.count === 1;
}

export async function insertDelivery(
  w: DbTransaction,
  d: { messageId: string; event: string; bounceType?: string | null; provider: string; providerEventId?: string | null; webhookInboxId?: string | null; detail?: Record<string, string | number | boolean | null>; occurredAt: string },
): Promise<boolean> {
  const sql = sqlOf(w);
  const rows = await sql`
    insert into comms.message_deliveries (message_id, event, bounce_type, provider, provider_event_id, webhook_inbox_id, detail, occurred_at)
    values (${d.messageId}, ${d.event}, ${d.bounceType ?? null}, ${d.provider}, ${d.providerEventId ?? null}, ${d.webhookInboxId ?? null},
            ${sql.json((d.detail ?? {}) as never)}, ${d.occurredAt})
    on conflict do nothing returning id`;
  return rows.length === 1;
}

export async function recordFirstClick(w: DbTransaction, ref: string, userId: string): Promise<string | null> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`
    update comms.messages set first_clicked_at = coalesce(first_clicked_at, now())
     where ref = ${ref} and recipient_user_id = ${userId} returning id`;
  return rows[0]?.id ?? null;
}

/** Messages and statuses for a subject (A-10, A-17, A-22; `ListMessagesForSubject`). Staff RLS applies. */
export async function messagesForSubject(tx: DbTransaction, subjectType: string, subjectId: string): Promise<{ id: string; ref: string; typeKey: string; channel: string; status: string; statusReason: string | null; createdAt: Date; sentAt: Date | null; deliveredAt: Date | null }[]> {
  return sqlOf(tx)`
    select m.id, m.ref, nt.key as "typeKey", m.channel, m.status, m.status_reason as "statusReason", m.created_at as "createdAt",
           m.sent_at as "sentAt", m.delivered_at as "deliveredAt"
      from comms.messages m join comms.notification_types nt on nt.id = m.notification_type_id
     where m.subject_type = ${subjectType} and m.subject_id = ${subjectId} order by m.created_at`;
}

/** Rights messages whose email is still not sent after the alert window (job comms.rights_delivery_watch). */
export async function undeliveredRightsEmails(tx: DbTransaction, olderThanIso: string): Promise<{ id: string; ref: string; typeKey: string }[]> {
  return sqlOf(tx)`
    select m.id, m.ref, nt.key as "typeKey" from comms.messages m join comms.notification_types nt on nt.id = m.notification_type_id
     where m.channel = 'email' and m.priority_class = 'p1_rights' and m.status in ('queued','deferred','sending')
       and m.created_at < ${olderThanIso} order by m.created_at limit 200`;
}

/** `sent` for more than 24 h without a final provider event (job comms.reconcile_provider_status). */
export async function staleSentMessages(tx: DbTransaction, olderThanIso: string, limit: number): Promise<{ id: string; providerMessageId: string }[]> {
  return sqlOf(tx)`
    select id, provider_message_id as "providerMessageId" from comms.messages
     where status = 'sent' and channel = 'email' and provider_message_id is not null and sent_at < ${olderThanIso}
     order by sent_at limit ${limit}`;
}

/** Rights messages in the last day that have no email (A-01 tile input "rights messages without email"). */
export async function failedRightsMessages(tx: DbTransaction, sinceIso: string): Promise<{ id: string; ref: string; typeKey: string; status: string; statusReason: string | null; createdAt: Date }[]> {
  return sqlOf(tx)`
    select m.id, m.ref, nt.key as "typeKey", m.status, m.status_reason as "statusReason", m.created_at as "createdAt"
      from comms.messages m join comms.notification_types nt on nt.id = m.notification_type_id
     where m.priority_class = 'p1_rights' and m.channel = 'email' and m.status in ('failed','suppressed','bounced')
       and m.created_at >= ${sinceIso} order by m.created_at desc limit 100`;
}
