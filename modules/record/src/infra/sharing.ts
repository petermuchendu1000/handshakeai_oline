/** SQL for public handles, share links and items, and PDF snapshots (19 §2.2). */
import type { DbTransaction } from '@pantheons/kernel';
import { iso, sql } from './sql';

export interface HandleRow {
  id: string;
  practitioner_id: string;
  handle: string;
  status: 'enabled' | 'disabled' | 'released';
  is_indexable: boolean;
  previous_handles: string[];
  enabled_at: string | null;
  lock_version: number;
}

export async function findHandle(tx: DbTransaction, practitionerId: string): Promise<HandleRow | null> {
  const rows = await sql(tx)<HandleRow[]>`select id, practitioner_id, handle, status, is_indexable, previous_handles, enabled_at, lock_version
                                         from record.public_handles where practitioner_id = ${practitionerId}`;
  return rows[0] ? { ...rows[0], enabled_at: iso(rows[0].enabled_at) } : null;
}

/** profile.handle.claimed (19 §3.4): create disabled, or rename keeping the old handle for redirects. */
export async function upsertHandle(w: DbTransaction, practitionerId: string, handle: string): Promise<'created' | 'renamed' | 'unchanged'> {
  const s = sql(w);
  const existing = await findHandle(w, practitionerId);
  if (!existing) {
    await s`insert into record.public_handles (practitioner_id, handle) values (${practitionerId}, ${handle})`;
    return 'created';
  }
  if (existing.handle === handle) return 'unchanged';
  await s`update record.public_handles set handle = ${handle}, previous_handles = array_append(previous_handles, ${existing.handle})
           where practitioner_id = ${practitionerId} and status <> 'released'`;
  return 'renamed';
}

export async function setHandleStatus(w: DbTransaction, practitionerId: string, from: readonly HandleRow['status'][], to: HandleRow['status']): Promise<boolean> {
  const rows = await sql(w)`update record.public_handles set status = ${to},
      enabled_at = case when ${to} = 'enabled' then now() else enabled_at end,
      disabled_at = case when ${to} <> 'enabled' then now() else disabled_at end,
      is_indexable = case when ${to} = 'released' then false else is_indexable end
    where practitioner_id = ${practitionerId} and status = any (${from as string[]}::text[]) returning id`;
  return rows.length === 1;
}

export async function setIndexable(w: DbTransaction, practitionerId: string, isIndexable: boolean): Promise<boolean> {
  const rows = await sql(w)`update record.public_handles set is_indexable = ${isIndexable}
                             where practitioner_id = ${practitionerId} and status = 'enabled' returning id`;
  return rows.length === 1;
}

export interface LinkRow {
  id: string;
  practitioner_id: string;
  kind: 'private_link' | 'pdf_only';
  token_ciphertext: Buffer;
  sections: string[];
  expires_at: string | null;
  max_views: number | null;
  view_count: number;
  last_viewed_at: string | null;
  status: 'active' | 'revoked' | 'expired';
  revoked_at: string | null;
  record_snapshot_id: string | null;
  created_at: string;
  item_count: number;
}

const LINK_COLUMNS = `l.id, l.practitioner_id, l.kind, l.token_ciphertext, l.sections, l.expires_at, l.max_views, l.view_count, l.last_viewed_at, l.status,
  l.revoked_at, l.record_snapshot_id, l.created_at, (select count(*)::int from record.share_link_items i where i.share_link_id = l.id) as item_count`;

function link(r: unknown): LinkRow {
  const row = r as LinkRow;
  return { ...row, expires_at: iso(row.expires_at), last_viewed_at: iso(row.last_viewed_at), revoked_at: iso(row.revoked_at), created_at: iso(row.created_at)! };
}

export async function listLinks(tx: DbTransaction, practitionerId: string): Promise<LinkRow[]> {
  const rows = await sql(tx).unsafe(`select ${LINK_COLUMNS} from record.share_links l where l.practitioner_id = $1 order by l.created_at desc`, [practitionerId]);
  return rows.map(link);
}

export async function findLink(tx: DbTransaction, id: string): Promise<LinkRow | null> {
  const rows = await sql(tx).unsafe(`select ${LINK_COLUMNS} from record.share_links l where l.id = $1`, [id]);
  return rows[0] ? link(rows[0]) : null;
}

export async function insertLink(
  w: DbTransaction,
  l: { id: string; practitionerId: string; kind: LinkRow['kind']; tokenSha256: string; tokenCiphertext: Uint8Array; sections: readonly string[]; expiresAt: string | null; maxViews: number | null; snapshotId: string | null },
): Promise<void> {
  await sql(w)`insert into record.share_links (id, practitioner_id, kind, token_sha256, token_ciphertext, sections, expires_at, max_views, record_snapshot_id)
               values (${l.id}, ${l.practitionerId}, ${l.kind}, ${l.tokenSha256}, ${Buffer.from(l.tokenCiphertext)}, ${l.sections as string[]}::text[],
                       ${l.expiresAt}, ${l.maxViews}, ${l.snapshotId})`;
}

export async function insertLinkItem(w: DbTransaction, linkId: string, itemType: 'record_entry_lineage' | 'reference_letter', itemId: string, showClientName: boolean): Promise<void> {
  await sql(w)`insert into record.share_link_items (share_link_id, item_type, item_id, show_client_name, recorded_by)
               values (${linkId}, ${itemType}, ${itemId}, ${showClientName}, app.uid()) on conflict do nothing`;
}

export async function revokeLink(w: DbTransaction, id: string): Promise<boolean> {
  const rows = await sql(w)`update record.share_links set status = 'revoked', revoked_at = now() where id = ${id} and status = 'active' returning id`;
  return rows.length === 1;
}

export async function revokeAllLinks(w: DbTransaction, practitionerId: string): Promise<string[]> {
  const rows = await sql(w)<{ id: string }[]>`update record.share_links set status = 'revoked', revoked_at = now()
                                             where practitioner_id = ${practitionerId} and status = 'active' returning id`;
  return rows.map((r) => r.id);
}

export async function expireDueLinks(w: DbTransaction, limit: number): Promise<number> {
  const rows = await sql(w)`update record.share_links set status = 'expired'
                             where id in (select id from record.share_links where status = 'active' and expires_at <= now() limit ${limit}) returning id`;
  return rows.length;
}

/** As app_retention: links revoked or expired more than `days` ago, with their items (ephemeral, 35 R-121). */
export async function purgeEphemeralLinks(r: DbTransaction, days: number): Promise<number> {
  const s = sql(r);
  const ids = await s<{ id: string }[]>`select id from record.share_links
      where status in ('revoked','expired') and coalesce(revoked_at, expires_at, updated_at) < now() - make_interval(days => ${days})`;
  if (ids.length === 0) return 0;
  const list = ids.map((x) => x.id);
  await s`delete from record.share_link_items where share_link_id = any (${list}::uuid[])`;
  await s`delete from record.share_links where id = any (${list}::uuid[])`;
  return list.length;
}

export interface SnapshotRow {
  id: string;
  practitioner_id: string;
  sections: string[];
  entry_ids: string[];
  letter_ids: string[];
  file_id: string | null;
  render_status: 'queued' | 'rendered' | 'failed';
  is_mvp_basic: boolean;
  recorded_at: string;
}

export async function insertSnapshot(
  w: DbTransaction,
  s: { id: string; practitionerId: string; sections: readonly string[]; entryIds: readonly string[]; letterIds: readonly string[]; isMvpBasic: boolean },
): Promise<void> {
  await sql(w)`insert into record.record_snapshots (id, practitioner_id, sections, entry_ids, letter_ids, is_mvp_basic, recorded_by)
               values (${s.id}, ${s.practitionerId}, ${s.sections as string[]}::text[], ${s.entryIds as string[]}::uuid[], ${s.letterIds as string[]}::uuid[], ${s.isMvpBasic}, app.uid())`;
}

export async function findSnapshot(tx: DbTransaction, id: string): Promise<SnapshotRow | null> {
  const rows = await sql(tx)<SnapshotRow[]>`select id, practitioner_id, sections, entry_ids, letter_ids, file_id, render_status, is_mvp_basic, recorded_at
                                           from record.record_snapshots where id = ${id}`;
  return rows[0] ? { ...rows[0], recorded_at: iso(rows[0].recorded_at)! } : null;
}

export async function listSnapshots(tx: DbTransaction, practitionerId: string): Promise<SnapshotRow[]> {
  const rows = await sql(tx)<SnapshotRow[]>`select id, practitioner_id, sections, entry_ids, letter_ids, file_id, render_status, is_mvp_basic, recorded_at
                                           from record.record_snapshots where practitioner_id = ${practitionerId} order by recorded_at desc`;
  return rows.map((r) => ({ ...r, recorded_at: iso(r.recorded_at)! }));
}

export async function finishSnapshot(w: DbTransaction, id: string, to: 'rendered' | 'failed', fileId: string | null): Promise<boolean> {
  const rows = await sql(w)`update record.record_snapshots set render_status = ${to}, file_id = ${fileId} where id = ${id} and render_status = 'queued' returning id`;
  return rows.length === 1;
}

export interface PublicRecordRow {
  state: 'enabled' | 'not_shared' | 'released' | 'not_found' | 'redirect';
  handle: string | null;
  is_indexable: boolean;
  public_sections: string[] | null;
  entries: Record<string, unknown>[] | null;
  as_of: string | null;
}

export async function publicRecord(tx: DbTransaction, handle: string): Promise<PublicRecordRow> {
  const rows = await sql(tx)<PublicRecordRow[]>`select * from record.public_record(${handle})`;
  return { ...rows[0]!, as_of: iso(rows[0]!.as_of) };
}

export interface PublicMastheadRow {
  practitioner_id: string;
  record_ref: string | null;
  headline_level_code: string | null;
  headline_level_rank: number | null;
  levels: { field_id: string; level_code: string; since: string }[];
  practitioner_since: string | null;
  hidden_credential_ids: string[];
  show_hours: boolean;
  updated_at: string | null;
}

export async function publicMasthead(tx: DbTransaction, handle: string): Promise<PublicMastheadRow | null> {
  const rows = await sql(tx)<PublicMastheadRow[]>`select * from record.public_masthead(${handle})`;
  return rows[0] ? { ...rows[0], practitioner_since: iso(rows[0].practitioner_since), updated_at: iso(rows[0].updated_at) } : null;
}

export async function publicEntryCodes(tx: DbTransaction, handle: string): Promise<Map<string, string>> {
  const rows = await sql(tx)<{ lineage_id: string; code: string }[]>`select * from record.public_entry_codes(${handle})`;
  return new Map(rows.map((r) => [r.lineage_id, r.code]));
}

export interface ResolvedLinkRow {
  state: 'active' | 'withdrawn' | 'expired' | 'not_found';
  kind: string | null;
  sections: string[] | null;
  items: Record<string, unknown>[] | null;
  practitioner_id: string | null;
  record_ref: string | null;
  record_snapshot_id: string | null;
  expires_at: string | null;
}

export async function resolveLink(tx: DbTransaction, token: string): Promise<ResolvedLinkRow> {
  const rows = await sql(tx)<ResolvedLinkRow[]>`select * from record.resolve_share_link(${token})`;
  return { ...rows[0]!, expires_at: iso(rows[0]!.expires_at) };
}

export async function recordSummary(tx: DbTransaction, practitionerId: string): Promise<Record<string, unknown> | null> {
  const rows = await sql(tx)<{ s: Record<string, unknown> | null }[]>`select record.record_summary(${practitionerId}) as s`;
  return rows[0]?.s ?? null;
}
