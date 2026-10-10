/** Message queries (22 §5.2): GetMessageSnapshot, ListMessagesForSubject, GetSendCapacity, GetInboundMessage, ExportPractitionerData. */
import { bareAddress } from '../domain/inbound';
import { sha256Hex } from '../domain/render';
import { ExportPractitionerData, GetInboundMessage, GetMessageSnapshot, GetSendCapacity, ListMessagesForSubject } from '@pantheons/contracts/comms';
import { sqlOf } from '@pantheons/db';
import { defineQuery, ok } from '@pantheons/kernel';
import { nextUtcDayStart } from '../domain/channels';
import { budgetRows, sendCapacity } from '../infra/budget-repo';
import { inboundById } from '../infra/inbound-repo';
import { failedRightsMessages, messagesForSubject } from '../infra/messages-repo';
import { readNumber } from '../infra/parameters';
import { hasAnyStaffRole, isSignedIn, COMMS_READERS } from '../commands/authorize';

export const getMessageSnapshotQuery = defineQuery(GetMessageSnapshot, {
  authorize: (actor) => isSignedIn(actor) || actor.kind === 'system',
  handler: async (ctx, input) => {
    // RLS: the owner sees their own messages; staff need comms:read.
    const rows = await sqlOf(ctx.tx)<{ id: string; ref: string; typeKey: string; channel: 'email'; status: string; templateVersionId: string; decisionRecordId: string | null; subject: string | null; textBody: string | null; facts: { label: string; value: string }[] | null; createdAt: Date }[]>`
      select m.id, m.ref, nt.key as "typeKey", m.channel, m.status, m.template_version_id as "templateVersionId", m.decision_record_id as "decisionRecordId",
             b.subject, b.text_body as "textBody", b.facts, m.created_at as "createdAt"
        from comms.messages m join comms.notification_types nt on nt.id = m.notification_type_id left join comms.message_bodies b on b.id = m.body_id
       where (${input.messageId ?? null}::uuid is not null and m.id = ${input.messageId ?? null}::uuid) or (${input.ref ?? null}::text is not null and m.ref = ${input.ref ?? null})`;
    const m = rows[0];
    if (!m) return ok(null);
    const timeline = await sqlOf(ctx.tx)<{ event: string; occurredAt: Date }[]>`select event, occurred_at as "occurredAt" from comms.message_deliveries where message_id = ${m.id} order by occurred_at`;
    return ok({ ...m, facts: Array.isArray(m.facts) ? m.facts : [], createdAt: m.createdAt.toISOString(), timeline: timeline.map((t) => ({ event: t.event, occurredAt: t.occurredAt.toISOString() })) });
  },
});

export const listMessagesForSubjectQuery = defineQuery(ListMessagesForSubject, {
  authorize: (actor) => hasAnyStaffRole(actor, COMMS_READERS) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const rows = await messagesForSubject(ctx.tx, input.subjectType, input.subjectId);
    return ok(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), sentAt: r.sentAt ? r.sentAt.toISOString() : null, deliveredAt: r.deliveredAt ? r.deliveredAt.toISOString() : null })));
  },
});

export const getSendCapacityQuery = defineQuery(GetSendCapacity, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const headroom = await readNumber(ctx, 'comms.resend_nudge_headroom');
    const cap = await sendCapacity(ctx.tx, headroom.ok ? headroom.value : 20, ctx.now);
    const rows = await budgetRows(ctx.tx, ctx.now);
    const day = rows.find((r) => r.period === 'day');
    const month = rows.find((r) => r.period === 'month');
    const forClass = cap.find((c) => c.priorityClass === input.priorityClass);
    const remaining = forClass ? Math.min(forClass.dayRemaining, forClass.monthRemaining) : 0;
    const failed = await failedRightsMessages(ctx.tx, new Date(Date.parse(ctx.now) - 86400_000).toISOString());
    return ok({
      classes: cap.map((c) => ({ priorityClass: c.priorityClass, dayRemaining: c.dayRemaining, monthRemaining: c.monthRemaining })),
      day: day ? { limit: day.limitCount, used: day.usedCount, reserve: day.reserveCount, deferred: day.deferredCount } : null,
      month: month ? { limit: month.limitCount, used: month.usedCount } : null,
      upgradeTriggered: cap.some((c) => c.upgradeTriggered),
      sendsNow: Math.min(input.count, remaining),
      sendsLater: Math.max(input.count - remaining, 0),
      nextWindowAt: nextUtcDayStart(ctx.now),
      failedRightsMessages: failed.length,
    });
  },
});

export const getInboundMessageQuery = defineQuery(GetInboundMessage, {
  authorize: (actor) => actor.kind === 'system' || hasAnyStaffRole(actor, ['support_agent']),
  handler: async (ctx, input) => {
    const m = await inboundById(ctx.tx, input.inboundMessageId);
    if (m === null) return ok(null);
    const { fromHeader, messageId, status: _status, ...rest } = m;
    return ok({
      ...rest,
      receivedAt: m.receivedAt.toISOString(),
      fromAddress: fromHeader === null ? null : bareAddress(fromHeader).toLowerCase(),
      subject: m.subject === null ? null : m.subject.slice(0, 200),
      messageIdSha256: messageId === null ? null : await sha256Hex(messageId.trim().toLowerCase()),
    });
  },
});

export const exportPractitionerDataQuery = defineQuery(ExportPractitionerData, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const sql = sqlOf(ctx.tx);
    const messages = await sql<{ ref: string; typeKey: string; channel: string; status: string; createdAt: Date; subject: string | null; textBody: string | null }[]>`
      select m.ref, nt.key as "typeKey", m.channel, m.status, m.created_at as "createdAt", b.subject, b.text_body as "textBody"
        from comms.messages m join comms.notification_types nt on nt.id = m.notification_type_id left join comms.message_bodies b on b.id = m.body_id
       where m.recipient_user_id = ${input.userId} order by m.created_at`;
    const notifications = await sql<{ title: string; status: string; createdAt: Date }[]>`select title, status, created_at as "createdAt" from comms.in_app_notifications where recipient_user_id = ${input.userId} order by created_at`;
    const preferences = await sql<{ category: string; channel: string; isEnabled: boolean; digest: string }[]>`select category, channel, is_enabled as "isEnabled", digest from comms.notification_preferences where user_id = ${input.userId}`;
    const q = await sql<{ isEnabled: boolean; startLocal: string; endLocal: string; timeZone: string | null }[]>`select is_enabled as "isEnabled", to_char(start_local,'HH24:MI') as "startLocal", to_char(end_local,'HH24:MI') as "endLocal", time_zone as "timeZone" from comms.quiet_hours where user_id = ${input.userId}`;
    return ok({ messages: messages.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })), notifications: notifications.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() })), preferences, quietHours: q[0] ?? null });
  },
});
