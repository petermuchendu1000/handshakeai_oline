/** SQL for reply routes and inbound messages (22 §2.2, §4.8; 35 R-149). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface ReplyRouteRow {
  readonly id: string;
  readonly routeKind: 'message_reply' | 'static_inbound';
  readonly messageId: string | null;
  readonly targetType: 'ticket' | 'support_inbox';
  readonly targetId: string | null;
  readonly allowedSenderSha256: string | null;
  readonly spamScoreThreshold: number | null;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
}

const ROUTE_COLUMNS = `id, route_kind as "routeKind", message_id as "messageId", target_type as "targetType", target_id as "targetId",
  allowed_sender_sha256 as "allowedSenderSha256", spam_score_threshold::float8 as "spamScoreThreshold", expires_at as "expiresAt", revoked_at as "revokedAt"`;

export async function routeByTokenHash(tx: DbTransaction, tokenSha256: string): Promise<ReplyRouteRow | null> {
  const rows = await sqlOf(tx).unsafe<ReplyRouteRow[]>(`select ${ROUTE_COLUMNS} from comms.reply_routes where token_sha256 = $1`, [tokenSha256]);
  return rows[0] ?? null;
}

export async function routeByStaticAddress(tx: DbTransaction, address: string): Promise<ReplyRouteRow | null> {
  const rows = await sqlOf(tx).unsafe<ReplyRouteRow[]>(`select ${ROUTE_COLUMNS} from comms.reply_routes where static_address = $1 and revoked_at is null`, [address]);
  return rows[0] ?? null;
}

export async function insertReplyRoute(w: DbTransaction, r: { tokenSha256: string; messageId: string; targetId: string; allowedSenderSha256: string; expiresAt: string }): Promise<string> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into comms.reply_routes (route_kind, token_sha256, message_id, target_module, target_type, target_id, allowed_sender_sha256, expires_at)
    values ('message_reply', ${r.tokenSha256}, ${r.messageId}, 'support', 'ticket', ${r.targetId}, ${r.allowedSenderSha256}, ${r.expiresAt})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function expireReplyRoutes(w: DbTransaction): Promise<number> {
  const r = await sqlOf(w)`update comms.reply_routes set revoked_at = now() where route_kind = 'message_reply' and revoked_at is null and expires_at < now()`;
  return r.count;
}

export async function insertInbound(
  w: DbTransaction,
  m: { webhookInboxId: string; replyRouteId: string | null; threadKey: string | null; fromAddressSha256: string; textBody: string; status: 'routed' | 'rejected'; rejectReason: string | null; receivedAt: string },
): Promise<{ id: string; created: boolean }> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`
    insert into comms.inbound_messages (webhook_inbox_id, reply_route_id, thread_key, from_address_sha256, text_body, status, reject_reason, received_at)
    values (${m.webhookInboxId}, ${m.replyRouteId}, ${m.threadKey}, ${m.fromAddressSha256}, ${m.textBody}, ${m.status}, ${m.rejectReason}, ${m.receivedAt})
    on conflict (webhook_inbox_id) do nothing returning id`;
  if (rows[0]) return { id: rows[0].id, created: true };
  const existing = await sql<{ id: string }[]>`select id from comms.inbound_messages where webhook_inbox_id = ${m.webhookInboxId}`;
  return { id: (existing[0] as { id: string }).id, created: false };
}

export interface InboundView {
  readonly id: string;
  readonly textBody: string;
  readonly attachmentFileIds: string[];
  readonly threadKey: string | null;
  readonly fromAddressSha256: string;
  readonly status: string;
  readonly targetType: string | null;
  readonly targetId: string | null;
  readonly receivedAt: Date;
  readonly fromHeader: string | null;
  readonly subject: string | null;
  readonly messageId: string | null;
}

export async function inboundById(tx: DbTransaction, id: string): Promise<InboundView | null> {
  const rows = await sqlOf(tx)<InboundView[]>`
    select i.id, i.text_body as "textBody", i.attachment_file_ids as "attachmentFileIds", i.thread_key as "threadKey",
           i.from_address_sha256 as "fromAddressSha256", i.status, r.target_type as "targetType", r.target_id as "targetId",
           i.received_at as "receivedAt", w.payload -> 'data' ->> 'from' as "fromHeader",
           w.payload -> 'data' ->> 'subject' as "subject", w.payload -> 'data' ->> 'message_id' as "messageId"
      from comms.inbound_messages i left join comms.reply_routes r on r.id = i.reply_route_id
      left join platform.webhook_inbox w on w.id = i.webhook_inbox_id where i.id = ${id}`;
  return rows[0] ?? null;
}

/** At most one automatic reply per sender per day (22 §4.8 "invalid"). */
export async function rejectedTodayFrom(tx: DbTransaction, fromAddressSha256: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from comms.inbound_messages
                                               where from_address_sha256 = ${fromAddressSha256} and status = 'rejected' and received_at > now() - interval '1 day'`;
  return rows[0]?.n ?? 0;
}

/** The webhook inbox row through `platform.receive_webhook` (SQL half of 26's ReceiveWebhook, writer_comms for Resend). */
export async function insertWebhookInbox(w: DbTransaction, i: { endpoint: string; providerEventId: string | null; providerEventType: string | null; rawBodySha256: string; payload: unknown; headers: Record<string, string> }): Promise<{ id: string; duplicate: boolean }> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string; duplicate: boolean }[]>`
    select id, duplicate from platform.receive_webhook('resend', ${i.endpoint}, ${i.providerEventId}, ${i.providerEventType}, true, 'svix',
                                                       ${i.rawBodySha256}, ${sql.json(i.payload as never)}, ${sql.json(i.headers as never)})`;
  return rows[0] as { id: string; duplicate: boolean };
}

export async function webhookInboxPayload(tx: DbTransaction, id: string): Promise<{ payload: unknown; endpoint: string; providerEventType: string | null; recordedAt: Date } | null> {
  const rows = await sqlOf(tx)<{ payload: unknown; endpoint: string; providerEventType: string | null; recordedAt: Date }[]>`
    select payload, endpoint, provider_event_type as "providerEventType", recorded_at as "recordedAt" from platform.webhook_inbox where id = ${id}`;
  return rows[0] ?? null;
}
