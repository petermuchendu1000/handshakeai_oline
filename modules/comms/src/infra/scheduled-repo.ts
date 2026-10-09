/** SQL for scheduled notifications (22 §2.2, §3.6). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface ScheduledRow {
  readonly id: string;
  readonly typeId: string;
  readonly typeKey: string;
  readonly recipientUserId: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly conditionQuery: string;
  readonly dueAt: Date;
  readonly repeatEverySeconds: number | null;
  readonly cancelOnEvents: string[];
  readonly lockVersion: number;
}

export async function insertScheduled(w: DbTransaction, s: { typeId: string; recipientUserId: string; subjectType: string; subjectId: string; conditionQuery: string; dueAt: string; repeatEverySeconds: number | null; cancelOnEvents: readonly string[] }): Promise<string | null> {
  const rows = await sqlOf(w)<{ id: string }[]>`
    insert into comms.scheduled_notifications (notification_type_id, recipient_user_id, subject_type, subject_id, condition_query, due_at,
      repeat_every_seconds, cancel_on_events)
    values (${s.typeId}, ${s.recipientUserId}, ${s.subjectType}, ${s.subjectId}, ${s.conditionQuery}, ${s.dueAt}, ${s.repeatEverySeconds},
            ${s.cancelOnEvents as string[]})
    on conflict (notification_type_id, subject_type, subject_id) where status = 'pending' do nothing
    returning id`;
  return rows[0]?.id ?? null;
}

export async function dueScheduled(tx: DbTransaction, limit: number): Promise<ScheduledRow[]> {
  return sqlOf(tx)<ScheduledRow[]>`
    select s.id, nt.id as "typeId", nt.key as "typeKey", s.recipient_user_id as "recipientUserId", s.subject_type as "subjectType",
           s.subject_id as "subjectId", s.condition_query as "conditionQuery", s.due_at as "dueAt",
           s.repeat_every_seconds as "repeatEverySeconds", s.cancel_on_events as "cancelOnEvents", s.lock_version as "lockVersion"
      from comms.scheduled_notifications s join comms.notification_types nt on nt.id = s.notification_type_id
     where s.status = 'pending' and s.due_at <= now() order by s.due_at limit ${limit} for update of s skip locked`;
}

export async function cancelScheduledForEvent(w: DbTransaction, eventType: string, subjectIds: readonly string[]): Promise<number> {
  if (subjectIds.length === 0) return 0;
  const r = await sqlOf(w)`update comms.scheduled_notifications set status = 'cancelled'
                           where status = 'pending' and ${eventType} = any (cancel_on_events) and subject_id = any (${subjectIds as string[]}::uuid[])`;
  return r.count;
}

export async function markFired(w: DbTransaction, id: string, messageId: string | null, nextDueAt: string | null): Promise<void> {
  const sql = sqlOf(w);
  if (nextDueAt !== null) {
    await sql`update comms.scheduled_notifications set due_at = ${nextDueAt}, fired_message_id = coalesce(${messageId}::uuid, fired_message_id) where id = ${id}`;
  } else {
    await sql`update comms.scheduled_notifications set status = 'fired', fired_message_id = ${messageId} where id = ${id}`;
  }
}

export async function cancelScheduled(w: DbTransaction, id: string): Promise<void> {
  await sqlOf(w)`update comms.scheduled_notifications set status = 'cancelled' where id = ${id} and status = 'pending'`;
}
