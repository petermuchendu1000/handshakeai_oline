/** SQL for the pre-account waitlist (14 §2.2 waitlist_subscriptions, waitlist_notifications; §3.4, §4.3). */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './db';

export interface SubscriptionRow { id: string; panelId: string | null; status: 'pending_confirmation' | 'confirmed' | 'unsubscribed' | 'suppressed'; confirmTokenSha256: string | null; confirmExpiresAt: string | null; countryCode: string }

type Raw = { id: string; panel_id: string | null; status: SubscriptionRow['status']; confirm_token_sha256: string | null; confirm_expires_at: Date | null; country_code: string };
const toRow = (r: Raw): SubscriptionRow => ({ id: r.id, panelId: r.panel_id, status: r.status, confirmTokenSha256: r.confirm_token_sha256, confirmExpiresAt: r.confirm_expires_at?.toISOString() ?? null, countryCode: r.country_code });

/** The live (pending or confirmed) subscription of an email for a panel, else the latest one. */
export async function findSubscription(w: DbTransaction, panelId: string | null, emailHmac: string): Promise<SubscriptionRow | null> {
  const rows = await sql(w)<Raw[]>`
    select id, panel_id, status, confirm_token_sha256, confirm_expires_at, country_code from staffing.waitlist_subscriptions
     where panel_id is not distinct from ${panelId}::uuid and email_hmac = ${emailHmac}
     order by (status in ('pending_confirmation','confirmed')) desc, created_at desc limit 1`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function findSubscriptionById(w: DbTransaction, id: string): Promise<SubscriptionRow | null> {
  const rows = await sql(w)<Raw[]>`select id, panel_id, status, confirm_token_sha256, confirm_expires_at, country_code from staffing.waitlist_subscriptions where id = ${id}`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function insertSubscription(w: DbTransaction, s: {
  id: string; panelId: string | null; fieldFreeText: string | null; subFieldIds: string[]; email: string; emailHmac: string; countryCode: string;
  weeklyHoursBand: string | null; consentUpdates: boolean; consentTextVersion: string; tokenSha256: string; expiresAt: string; sourcePageId: string;
}): Promise<void> {
  await sql(w)`insert into staffing.waitlist_subscriptions (id, panel_id, field_free_text, sub_field_ids, email, email_hmac, country_code, weekly_hours_band,
      consent_opening_alerts, consent_updates, consent_text_version, status, confirm_token_sha256, confirm_expires_at, source_page_id)
    values (${s.id}, ${s.panelId}, ${s.fieldFreeText}, ${s.subFieldIds}, ${s.email}, ${s.emailHmac}, ${s.countryCode}, ${s.weeklyHoursBand},
      true, ${s.consentUpdates}, ${s.consentTextVersion}, 'pending_confirmation', ${s.tokenSha256}, ${s.expiresAt}, ${s.sourcePageId})`;
}

export async function renewPending(w: DbTransaction, id: string, expiresAt: string): Promise<void> {
  await sql(w)`update staffing.waitlist_subscriptions set confirm_expires_at = ${expiresAt} where id = ${id} and status = 'pending_confirmation'`;
}

export async function confirmSubscription(w: DbTransaction, id: string, at: string): Promise<boolean> {
  const rows = await sql(w)`update staffing.waitlist_subscriptions set status = 'confirmed', confirmed_at = ${at}, confirm_token_sha256 = null, confirm_expires_at = null
    where id = ${id} and status = 'pending_confirmation' returning id`;
  return rows.length === 1;
}

export async function unsubscribe(w: DbTransaction, id: string, at: string): Promise<boolean> {
  const rows = await sql(w)`update staffing.waitlist_subscriptions set status = 'unsubscribed', unsubscribed_at = ${at}, email = null,
      confirm_token_sha256 = null, confirm_expires_at = null
    where id = ${id} and status in ('confirmed','pending_confirmation','suppressed') returning id`;
  return rows.length === 1;
}

export async function suppressByHmac(w: DbTransaction, emailHmac: string): Promise<number> {
  const rows = await sql(w)`update staffing.waitlist_subscriptions set status = 'suppressed' where email_hmac = ${emailHmac} and status = 'confirmed' returning id`;
  return rows.length;
}

export async function linkToPractitioner(w: DbTransaction, emailHmac: string, practitionerId: string): Promise<number> {
  const rows = await sql(w)`update staffing.waitlist_subscriptions set converted_practitioner_id = ${practitionerId}
    where email_hmac = ${emailHmac} and converted_practitioner_id is null and status in ('confirmed','pending_confirmation') returning id`;
  return rows.length;
}

/** Confirmed subscribers of a panel in the given countries without a notification for this trigger. */
export async function subscribersToNotify(tx: DbTransaction, panelId: string, countryCodes: readonly string[] | null, triggerRef: string): Promise<{ id: string; confirmedAt: string }[]> {
  const rows = await sql(tx)<{ id: string; confirmed_at: Date }[]>`
    select s.id, s.confirmed_at from staffing.waitlist_subscriptions s
     where s.panel_id = ${panelId} and s.status = 'confirmed'
       and (${countryCodes === null} or s.country_code = any(${countryCodes ?? []}::text[]))
       and not exists (select 1 from staffing.waitlist_notifications n where n.subscription_id = s.id and n.trigger_ref = ${triggerRef})
     order by s.confirmed_at`;
  return rows.map((r) => ({ id: r.id, confirmedAt: r.confirmed_at.toISOString() }));
}

export async function scheduledPerDay(tx: DbTransaction, fromDay: string): Promise<Record<string, number>> {
  const rows = await sql(tx)<{ day: string; n: number }[]>`select scheduled_for::text as day, count(*)::int as n from staffing.waitlist_notifications where scheduled_for >= ${fromDay}::date group by 1`;
  return Object.fromEntries(rows.map((r) => [r.day, r.n]));
}

export async function insertNotification(w: DbTransaction, n: { subscriptionId: string; triggerType: string; triggerRef: string; scheduledFor: string }): Promise<string | null> {
  const rows = await sql(w)<{ id: string }[]>`insert into staffing.waitlist_notifications (subscription_id, trigger_type, trigger_ref, scheduled_for)
    values (${n.subscriptionId}, ${n.triggerType}, ${n.triggerRef}, ${n.scheduledFor}) on conflict (subscription_id, trigger_ref) do nothing returning id`;
  return rows[0]?.id ?? null;
}

/** Notifications due today or earlier whose event has not been emitted yet (the daily drain). */
export async function dueNotifications(tx: DbTransaction, today: string, limit: number): Promise<{ id: string; subscriptionId: string; triggerType: string; triggerRef: string; scheduledFor: string }[]> {
  const rows = await sql(tx)<{ id: string; subscription_id: string; trigger_type: string; trigger_ref: string; scheduled_for: string }[]>`
    select n.id, n.subscription_id, n.trigger_type, n.trigger_ref, n.scheduled_for::text from staffing.waitlist_notifications n
      join staffing.waitlist_subscriptions s on s.id = n.subscription_id and s.status = 'confirmed'
     where n.scheduled_for <= ${today}::date
       and not exists (select 1 from platform.outbox_events e where e.type = 'staffing.waitlist.notified' and e.aggregate_id = n.subscription_id
                         and e.payload ->> 'trigger_ref' = n.trigger_ref)
     order by n.scheduled_for, n.recorded_at limit ${limit}`;
  return rows.map((r) => ({ id: r.id, subscriptionId: r.subscription_id, triggerType: r.trigger_type, triggerRef: r.trigger_ref, scheduledFor: r.scheduled_for }));
}

export async function countryCodeFor(tx: DbTransaction, text: string): Promise<string | null> {
  const t = text.trim();
  if (t.length === 0) return null;
  const rows = await sql(tx)<{ code: string }[]>`select code from platform.countries where upper(code) = upper(${t}) or lower(name) = lower(${t}) limit 1`;
  return rows[0]?.code ?? null;
}

export async function contactFor(tx: DbTransaction, id: string): Promise<{ email: string | null; status: string; panelId: string | null } | null> {
  const rows = await sql(tx)<{ email: string | null; status: string; panel_id: string | null }[]>`select email, status, panel_id from staffing.waitlist_subscriptions where id = ${id}`;
  const r = rows[0];
  return r ? { email: r.email, status: r.status, panelId: r.panel_id } : null;
}
