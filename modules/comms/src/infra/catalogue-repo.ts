/** SQL for the notification-type catalogue (22 §2.2). One function per statement; the caller passes its transaction. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { CatalogueType } from '../domain/catalogue';

export interface TypeRow extends CatalogueType {
  readonly id: string;
}

const COLUMNS = `id, key, audience, recipient_rule as "recipientRule", category, in_app_group as "inAppGroup",
  priority_class as "priorityClass", default_channels as "defaultChannels", allowed_channels as "allowedChannels",
  locked_channels as "lockedChannels", respects_quiet_hours as "respectsQuietHours",
  is_lock_screen_private as "isLockScreenPrivate", is_action_needed as "isActionNeeded", trigger_events as "triggerEvents",
  resolve_on_events as "resolveOnEvents", condition_query as "conditionQuery", facts_query as "factsQuery",
  linked_page_id as "linkedPageId", commitments, required_variables as "requiredVariables",
  dedupe_window_seconds as "dedupeWindowSeconds", digestible, status`;

export async function typesForEvent(tx: DbTransaction, eventType: string): Promise<{ trigger: TypeRow[]; resolve: TypeRow[] }> {
  const rows = await sqlOf(tx).unsafe<(TypeRow & { match: string })[]>(
    `select ${COLUMNS}, case when $1 = any (trigger_events) then 'trigger' else 'resolve' end as match
       from comms.notification_types where status = 'active' and ($1 = any (trigger_events) or $1 = any (resolve_on_events))
      order by key`,
    [eventType],
  );
  // A type may list the event in both columns; it is then a trigger (and its own resolve is a no-op).
  const resolveRows = await sqlOf(tx).unsafe<TypeRow[]>(
    `select ${COLUMNS} from comms.notification_types where status = 'active' and $1 = any (resolve_on_events) order by key`,
    [eventType],
  );
  return { trigger: rows.filter((r) => r.match === 'trigger'), resolve: resolveRows };
}

export async function typeByKey(tx: DbTransaction, key: string): Promise<TypeRow | null> {
  const rows = await sqlOf(tx).unsafe<TypeRow[]>(`select ${COLUMNS} from comms.notification_types where key = $1`, [key]);
  return rows[0] ?? null;
}

export async function typeById(tx: DbTransaction, id: string): Promise<TypeRow | null> {
  const rows = await sqlOf(tx).unsafe<TypeRow[]>(`select ${COLUMNS} from comms.notification_types where id = $1`, [id]);
  return rows[0] ?? null;
}

export async function allTypes(tx: DbTransaction): Promise<TypeRow[]> {
  return sqlOf(tx).unsafe<TypeRow[]>(`select ${COLUMNS} from comms.notification_types order by key`);
}

/** comms.SyncCatalogue (35 R-143 apply step): upsert by key; rows absent from code become `retired`. */
export async function upsertCatalogue(w: DbTransaction, rows: readonly CatalogueType[], version: number): Promise<{ upserted: number; retired: number }> {
  const sql = sqlOf(w);
  let upserted = 0;
  for (const r of rows) {
    await sql`
      insert into comms.notification_types (key, audience, category, in_app_group, priority_class, default_channels,
        allowed_channels, locked_channels, respects_quiet_hours, is_lock_screen_private, is_action_needed, trigger_events,
        recipient_rule, facts_query, condition_query, resolve_on_events, dedupe_window_seconds, digestible, linked_page_id,
        commitments, required_variables, catalogue_version, status, synced_at)
      values (${r.key}, ${r.audience}, ${r.category}, ${r.inAppGroup}, ${r.priorityClass}, ${r.defaultChannels as string[]},
        ${r.allowedChannels as string[]}, ${r.lockedChannels as string[]}, ${r.respectsQuietHours}, ${r.isLockScreenPrivate},
        ${r.isActionNeeded}, ${r.triggerEvents as string[]}, ${r.recipientRule}, ${r.factsQuery}, ${r.conditionQuery},
        ${r.resolveOnEvents as string[]}, ${r.dedupeWindowSeconds}, ${r.digestible}, ${r.linkedPageId}, ${r.commitments as string[]},
        ${r.requiredVariables as string[]}, ${version}, ${r.status}, now())
      on conflict (key) do update set audience = excluded.audience, category = excluded.category, in_app_group = excluded.in_app_group,
        priority_class = excluded.priority_class, default_channels = excluded.default_channels, allowed_channels = excluded.allowed_channels,
        locked_channels = excluded.locked_channels, respects_quiet_hours = excluded.respects_quiet_hours,
        is_lock_screen_private = excluded.is_lock_screen_private, is_action_needed = excluded.is_action_needed,
        trigger_events = excluded.trigger_events, recipient_rule = excluded.recipient_rule, facts_query = excluded.facts_query,
        condition_query = excluded.condition_query, resolve_on_events = excluded.resolve_on_events,
        dedupe_window_seconds = excluded.dedupe_window_seconds, digestible = excluded.digestible, linked_page_id = excluded.linked_page_id,
        commitments = excluded.commitments, required_variables = excluded.required_variables,
        catalogue_version = excluded.catalogue_version, status = excluded.status, synced_at = excluded.synced_at`;
    upserted += 1;
  }
  const keys = rows.map((r) => r.key);
  const retired = await sql`update comms.notification_types set status = 'retired', catalogue_version = ${version}, synced_at = now()
                             where status <> 'retired' and not (key = any (${keys}))`;
  return { upserted, retired: retired.count };
}

/** Deploy check comms.catalogue_complete (22 §2.2): active types without a published email or in-app template. */
export async function catalogueGaps(tx: DbTransaction): Promise<{ typeKey: string; channel: string; gap: string }[]> {
  return sqlOf(tx)<{ typeKey: string; channel: string; gap: string }[]>`select type_key as "typeKey", channel, gap from comms.catalogue_gaps()`;
}
