/** SQL for notification preferences, quiet hours and suppressions (22 §2.2, §4.9). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { PreferenceCell } from '../domain/channels';

export async function preferencesOf(tx: DbTransaction, userId: string): Promise<(PreferenceCell & { id: string; lockVersion: number; labOrgId: string | null; source: string })[]> {
  return sqlOf(tx)`
    select id, category, channel, is_enabled as "isEnabled", digest, project_id as "projectId", lab_org_id as "labOrgId", source,
           lock_version as "lockVersion"
      from comms.notification_preferences where user_id = ${userId} order by category, channel`;
}

export async function upsertPreference(
  w: DbTransaction,
  p: { userId: string; category: string; channel: string; isEnabled: boolean; digest: 'off' | 'daily' | 'weekly'; labOrgId: string | null; projectId: string | null; source: string },
): Promise<void> {
  const sql = sqlOf(w);
  const updated = await sql`
    update comms.notification_preferences set is_enabled = ${p.isEnabled}, digest = ${p.digest}, source = ${p.source}
     where user_id = ${p.userId} and category = ${p.category} and channel = ${p.channel}
       and coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${p.projectId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`;
  if (updated.count === 0) {
    await sql`insert into comms.notification_preferences (user_id, category, channel, is_enabled, digest, lab_org_id, project_id, source)
              values (${p.userId}, ${p.category}, ${p.channel}, ${p.isEnabled}, ${p.digest}, ${p.labOrgId}, ${p.projectId}, ${p.source})`;
  }
}

export interface QuietHoursRow {
  readonly isEnabled: boolean;
  readonly startLocal: string;
  readonly endLocal: string;
  readonly timeZone: string | null;
  readonly pushDailyCap: number;
}

export async function quietHoursOf(tx: DbTransaction, userId: string): Promise<QuietHoursRow | null> {
  const rows = await sqlOf(tx)<QuietHoursRow[]>`
    select is_enabled as "isEnabled", to_char(start_local, 'HH24:MI') as "startLocal", to_char(end_local, 'HH24:MI') as "endLocal",
           time_zone as "timeZone", push_daily_cap as "pushDailyCap"
      from comms.quiet_hours where user_id = ${userId}`;
  return rows[0] ?? null;
}

export async function upsertQuietHours(w: DbTransaction, userId: string, q: { isEnabled: boolean; startLocal: string; endLocal: string; timeZone: string | null; pushDailyCap: number }): Promise<void> {
  await sqlOf(w)`
    insert into comms.quiet_hours (user_id, is_enabled, start_local, end_local, time_zone, push_daily_cap)
    values (${userId}, ${q.isEnabled}, ${q.startLocal}::time, ${q.endLocal}::time, ${q.timeZone}, ${q.pushDailyCap})
    on conflict (user_id) do update set is_enabled = excluded.is_enabled, start_local = excluded.start_local,
      end_local = excluded.end_local, time_zone = excluded.time_zone`;
}

export interface SuppressionRow {
  readonly id: string;
  readonly channel: 'email' | 'sms';
  readonly reason: string;
  readonly scope: 'all_non_rights' | 'all';
  readonly createdAt: Date;
  readonly liftedAt: Date | null;
}

export async function activeSuppression(tx: DbTransaction, channel: 'email' | 'sms', addressSha256: string): Promise<SuppressionRow | null> {
  const rows = await sqlOf(tx)<SuppressionRow[]>`
    select id, channel, reason, scope, created_at as "createdAt", lifted_at as "liftedAt"
      from comms.suppressions where channel = ${channel} and address_sha256 = ${addressSha256} and lifted_at is null`;
  return rows[0] ?? null;
}

export async function insertSuppression(w: DbTransaction, s: { channel: 'email' | 'sms'; addressSha256: string; reason: string; scope: 'all_non_rights' | 'all'; sourceMessageId: string | null }): Promise<void> {
  await sqlOf(w)`
    insert into comms.suppressions (channel, address_sha256, reason, scope, source_message_id)
    values (${s.channel}, ${s.addressSha256}, ${s.reason}, ${s.scope}, ${s.sourceMessageId})
    on conflict do nothing`;
}

export async function liftSuppression(w: DbTransaction, id: string, liftedBy: string, reason: string): Promise<boolean> {
  const r = await sqlOf(w)`update comms.suppressions set lifted_at = now(), lifted_by = ${liftedBy}, lift_reason = ${reason} where id = ${id} and lifted_at is null`;
  return r.count === 1;
}

export async function listSuppressions(tx: DbTransaction, limit: number): Promise<(SuppressionRow & { addressSha256: string })[]> {
  return sqlOf(tx)`select id, channel, reason, scope, address_sha256 as "addressSha256", created_at as "createdAt", lifted_at as "liftedAt"
                     from comms.suppressions where lifted_at is null order by created_at desc limit ${limit}`;
}

/** Last bounce or complaint of a user's messages per channel (GetDeliverabilityStatus, E-47 banner). */
export async function lastDeliveryProblem(tx: DbTransaction, userId: string): Promise<{ channel: string; event: string; occurredAt: Date } | null> {
  const rows = await sqlOf(tx)<{ channel: string; event: string; occurredAt: Date }[]>`
    select m.channel, d.event, d.occurred_at as "occurredAt"
      from comms.message_deliveries d join comms.messages m on m.id = d.message_id
     where m.recipient_user_id = ${userId} and d.event in ('bounced','complained','failed')
     order by d.occurred_at desc limit 1`;
  return rows[0] ?? null;
}

export async function suppressedMessageCount(tx: DbTransaction, userId: string, sinceIso: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from comms.messages where recipient_user_id = ${userId} and status = 'suppressed' and created_at >= ${sinceIso}`;
  return rows[0]?.n ?? 0;
}
