/** SQL for copy gates and their usages (23 §2.2, §4.2; migration 20261008203000). */
import type { DbTransaction } from '@pantheons/kernel';
import type { Claimability, GateVariant } from '@pantheons/contracts/content';
import { int, iso, sql } from './sql';

export interface GateRow {
  id: string;
  key: string;
  commitmentId: string;
  source: 'catalogue' | 'mdx' | 'template';
  liveMessageKey: string;
  preliveMessageKey: string;
  cachedClaimability: Claimability;
  activeVariant: GateVariant;
  claimabilityAsOf: string | null;
  status: 'active' | 'retired';
}

const COLS = 'id, key, commitment_id, source, live_message_key, prelive_message_key, cached_claimability, active_variant, claimability_as_of, status';
type Raw = { id: string; key: string; commitment_id: string; source: GateRow['source']; live_message_key: string; prelive_message_key: string; cached_claimability: Claimability; active_variant: GateVariant; claimability_as_of: Date | null; status: GateRow['status'] };

const toRow = (r: Raw): GateRow => ({
  id: r.id, key: r.key, commitmentId: r.commitment_id, source: r.source, liveMessageKey: r.live_message_key,
  preliveMessageKey: r.prelive_message_key, cachedClaimability: r.cached_claimability, activeVariant: r.active_variant,
  claimabilityAsOf: iso(r.claimability_as_of), status: r.status,
});

export async function findGateByKey(tx: DbTransaction, key: string): Promise<GateRow | null> {
  const s = sql(tx);
  const rows = await s<Raw[]>`select ${s.unsafe(COLS)} from content.copy_gates where key = ${key}`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function findGatesByKeys(tx: DbTransaction, keys: readonly string[]): Promise<GateRow[]> {
  if (keys.length === 0) return [];
  const s = sql(tx);
  const rows = await s<Raw[]>`select ${s.unsafe(COLS)} from content.copy_gates where key = any (${[...keys] as string[]}::text[])`;
  return rows.map(toRow);
}

export async function listGatesForCommitment(tx: DbTransaction, commitmentId: string): Promise<GateRow[]> {
  const s = sql(tx);
  const rows = await s<Raw[]>`select ${s.unsafe(COLS)} from content.copy_gates where commitment_id = ${commitmentId} order by key`;
  return rows.map(toRow);
}

export async function listGates(tx: DbTransaction): Promise<GateRow[]> {
  const s = sql(tx);
  const rows = await s<Raw[]>`select ${s.unsafe(COLS)} from content.copy_gates order by key`;
  return rows.map(toRow);
}

export async function upsertGate(w: DbTransaction, g: {
  key: string; commitmentId: string; source: GateRow['source']; liveMessageKey: string; preliveMessageKey: string;
}): Promise<{ id: string }> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.copy_gates (key, commitment_id, source, live_message_key, prelive_message_key, status, synced_at)
    values (${g.key}, ${g.commitmentId}, ${g.source}, ${g.liveMessageKey}, ${g.preliveMessageKey}, 'active', now())
    on conflict (key) do update
       set commitment_id = excluded.commitment_id, source = excluded.source,
           live_message_key = excluded.live_message_key, prelive_message_key = excluded.prelive_message_key,
           status = 'active', synced_at = now()
    returning id`;
  return { id: rows[0]?.id as string };
}

/** Sets the cached claimability of every gate of one commitment; returns the gates whose variant moved. */
export async function cacheClaimability(w: DbTransaction, commitmentId: string, claimability: Claimability, asOf: string): Promise<{ key: string; variant: GateVariant; previousVariant: GateVariant }[]> {
  const s = sql(w);
  const rows = await s<{ key: string; active_variant: GateVariant; previous_variant: GateVariant }[]>`
    with before as (select id, active_variant from content.copy_gates where commitment_id = ${commitmentId})
    update content.copy_gates g
       set cached_claimability = ${claimability}, claimability_as_of = ${asOf}
      from before b
     where g.id = b.id
    returning g.key, g.active_variant, b.active_variant as previous_variant`;
  return rows.map((r) => ({ key: r.key, variant: r.active_variant, previousVariant: r.previous_variant }));
}

export async function retireGatesNotIn(w: DbTransaction, keys: readonly string[], source: GateRow['source']): Promise<number> {
  const s = sql(w);
  const rows = await s<{ key: string }[]>`
    update content.copy_gates set status = 'retired'
     where source = ${source} and status = 'active' and not (key = any (${[...keys] as string[]}::text[]))
    returning key`;
  return rows.length;
}

export async function replaceGateUsages(w: DbTransaction, copyGateId: string, usages: readonly { surface: 'route' | 'template' | 'component'; routeOrRef: string; pageId: string | null; cacheTag: string }[]): Promise<void> {
  const s = sql(w);
  await s`delete from content.copy_gate_usages where copy_gate_id = ${copyGateId}`;
  for (const u of usages) {
    await s`
      insert into content.copy_gate_usages (copy_gate_id, surface, route_or_ref, page_id, cache_tag)
      values (${copyGateId}, ${u.surface}, ${u.routeOrRef}, ${u.pageId}, ${u.cacheTag})
      on conflict (copy_gate_id, surface, route_or_ref) do nothing`;
  }
}

/** The cache tags to revalidate when a gate's variant changes (§4.2). */
export async function cacheTagsForGates(tx: DbTransaction, keys: readonly string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const s = sql(tx);
  const rows = await s<{ cache_tag: string; route_or_ref: string; surface: string }[]>`
    select u.cache_tag, u.route_or_ref, u.surface
      from content.copy_gate_usages u
      join content.copy_gates g on g.id = u.copy_gate_id
     where g.key = any (${[...keys] as string[]}::text[])`;
  const tags = new Set<string>();
  for (const k of keys) tags.add(`gate:${k}`);
  for (const r of rows) {
    tags.add(r.cache_tag);
    if (r.surface === 'route') tags.add(`route:${r.route_or_ref}`);
  }
  return [...tags];
}

export async function countGatesByVariant(tx: DbTransaction): Promise<{ live: number; prelive: number }> {
  const s = sql(tx);
  const rows = await s<{ variant: GateVariant; n: string }[]>`
    select active_variant as variant, count(*)::text as n from content.copy_gates where status = 'active' group by active_variant`;
  let live = 0;
  let prelive = 0;
  for (const r of rows) {
    if (r.variant === 'live') live = int(r.n);
    else prelive = int(r.n);
  }
  return { live, prelive };
}
