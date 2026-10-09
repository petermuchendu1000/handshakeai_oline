/** SQL for the expertise taxonomy, registries and coverage (11 §2.2, §3.7, §3.8). Public read; writer_profile writes. */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface FieldRow {
  readonly id: string;
  readonly parentId: string | null;
  readonly slug: string;
  readonly label: string;
  readonly synonyms: string[];
  readonly depth: number;
  readonly status: 'active' | 'retired';
  readonly introducedInVersion: number;
}

export interface CredentialTypeRow {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly category: string;
  readonly hasExpiry: boolean;
  readonly requiresNumber: boolean;
  readonly defaultFieldIds: string[];
  readonly countsForCredVer: boolean;
  readonly status: 'active' | 'retired';
}

export async function publishedVersion(tx: DbTransaction): Promise<{ id: string; versionNo: number; publishedAt: Date | null } | null> {
  const rows = await sqlOf(tx)<{ id: string; version_no: number; published_at: Date | null }[]>`
    select id, version_no, published_at from profile.taxonomy_versions where status = 'published' order by version_no desc limit 1`;
  return rows[0] ? { id: rows[0].id, versionNo: rows[0].version_no, publishedAt: rows[0].published_at } : null;
}

export async function listFields(tx: DbTransaction, upToVersion: number): Promise<FieldRow[]> {
  const rows = await sqlOf(tx)`select id, parent_id, slug, label, synonyms, depth, status, introduced_in_version from profile.fields
    where introduced_in_version <= ${upToVersion} order by depth, label`;
  return rows.map((r) => ({
    id: r['id'] as string,
    parentId: r['parent_id'] as string | null,
    slug: r['slug'] as string,
    label: r['label'] as string,
    synonyms: (r['synonyms'] as string[]) ?? [],
    depth: r['depth'] as number,
    status: r['status'] as 'active' | 'retired',
    introducedInVersion: r['introduced_in_version'] as number,
  }));
}

export async function listCredentialTypes(tx: DbTransaction, upToVersion: number): Promise<CredentialTypeRow[]> {
  const rows = await sqlOf(tx)`select id, code, label, category, has_expiry, requires_number, default_field_ids, counts_for_cred_ver, status
    from profile.credential_types where introduced_in_version <= ${upToVersion} order by label`;
  return rows.map((r) => ({
    id: r['id'] as string,
    code: r['code'] as string,
    label: r['label'] as string,
    category: r['category'] as string,
    hasExpiry: r['has_expiry'] as boolean,
    requiresNumber: r['requires_number'] as boolean,
    defaultFieldIds: (r['default_field_ids'] as string[]) ?? [],
    countsForCredVer: r['counts_for_cred_ver'] as boolean,
    status: r['status'] as 'active' | 'retired',
  }));
}

export async function listPracticeSettings(tx: DbTransaction, upToVersion: number): Promise<{ code: string; label: string }[]> {
  const rows = await sqlOf(tx)`select code, label from profile.practice_settings where introduced_in_version <= ${upToVersion} and status = 'active' order by label`;
  return rows.map((r) => ({ code: r['code'] as string, label: r['label'] as string }));
}

export async function findCredentialType(tx: DbTransaction, id: string): Promise<CredentialTypeRow | null> {
  const rows = await sqlOf(tx)`select id, code, label, category, has_expiry, requires_number, default_field_ids, counts_for_cred_ver, status
    from profile.credential_types where id = ${id}`;
  const r = rows[0];
  return r
    ? {
        id: r['id'] as string,
        code: r['code'] as string,
        label: r['label'] as string,
        category: r['category'] as string,
        hasExpiry: r['has_expiry'] as boolean,
        requiresNumber: r['requires_number'] as boolean,
        defaultFieldIds: (r['default_field_ids'] as string[]) ?? [],
        countsForCredVer: r['counts_for_cred_ver'] as boolean,
        status: r['status'] as 'active' | 'retired',
      }
    : null;
}

export async function fieldsStatus(tx: DbTransaction, ids: readonly string[]): Promise<Map<string, 'active' | 'retired'>> {
  const rows = await sqlOf(tx)<{ id: string; status: 'active' | 'retired' }[]>`select id, status from profile.fields where id = any(${ids as string[]}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r.status]));
}

export async function fieldParents(tx: DbTransaction): Promise<Map<string, string | null>> {
  const rows = await sqlOf(tx)<{ id: string; parent_id: string | null }[]>`select id, parent_id from profile.fields`;
  return new Map(rows.map((r) => [r.id, r.parent_id]));
}

// ---- Versions -----------------------------------------------------------------------------------------------------

export interface TaxonomyVersionRow {
  readonly id: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'published' | 'superseded';
  readonly changeSummary: string | null;
  readonly changes: unknown[];
  readonly publishedAt: Date | null;
}

export async function draftVersion(tx: DbTransaction): Promise<TaxonomyVersionRow | null> {
  const rows = await sqlOf(tx)`select id, version_no, status, change_summary, changes, published_at from profile.taxonomy_versions where status = 'draft'`;
  const r = rows[0];
  return r ? { id: r['id'] as string, versionNo: r['version_no'] as number, status: 'draft', changeSummary: r['change_summary'] as string | null, changes: r['changes'] as unknown[], publishedAt: null } : null;
}

export async function maxVersionNo(tx: DbTransaction): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select coalesce(max(version_no), 0)::int as n from profile.taxonomy_versions`;
  return rows[0]?.n ?? 0;
}

export async function upsertDraft(w: DbTransaction, versionNo: number, summary: string, changes: unknown[]): Promise<string> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string }[]>`insert into profile.taxonomy_versions (version_no, status, change_summary, changes)
    values (${versionNo}, 'draft', ${summary}, ${sql.json(changes as never)})
    on conflict (version_no) do update set change_summary = excluded.change_summary, changes = excluded.changes returning id`;
  return (rows[0] as { id: string }).id;
}

export async function supersedePublished(w: DbTransaction): Promise<void> {
  await sqlOf(w)`update profile.taxonomy_versions set status = 'superseded' where status = 'published'`;
}

export async function markPublished(w: DbTransaction, id: string, publishedBy: string, approvedBy: string | null): Promise<void> {
  await sqlOf(w)`update profile.taxonomy_versions set status = 'published', published_at = now(), published_by = ${publishedBy}, approved_by = ${approvedBy} where id = ${id}`;
}

export async function insertField(w: DbTransaction, f: { parentId: string | null; slug: string; label: string; synonyms: readonly string[]; depth: number; versionNo: number }): Promise<void> {
  await sqlOf(w)`insert into profile.fields (parent_id, slug, label, synonyms, depth, introduced_in_version)
    values (${f.parentId}, ${f.slug}, ${f.label}, ${f.synonyms as string[]}, ${f.depth}, ${f.versionNo})`;
}

export async function fieldBySlug(tx: DbTransaction, slug: string): Promise<{ id: string; depth: number } | null> {
  const rows = await sqlOf(tx)<{ id: string; depth: number }[]>`select id, depth from profile.fields where slug = ${slug}`;
  return rows[0] ?? null;
}

export async function renameField(w: DbTransaction, slug: string, label: string): Promise<void> {
  await sqlOf(w)`update profile.fields set label = ${label} where slug = ${slug}`;
}

export async function retireField(w: DbTransaction, slug: string, versionNo: number): Promise<void> {
  await sqlOf(w)`update profile.fields set status = 'retired', retired_in_version = ${versionNo} where slug = ${slug} and status = 'active'`;
}

export async function insertCredentialType(w: DbTransaction, t: { code: string; label: string; category: string; hasExpiry: boolean; requiresNumber: boolean; countsForCredVer: boolean; versionNo: number }): Promise<void> {
  await sqlOf(w)`insert into profile.credential_types (code, label, category, has_expiry, requires_number, counts_for_cred_ver, introduced_in_version)
    values (${t.code}, ${t.label}, ${t.category}, ${t.hasExpiry}, ${t.requiresNumber}, ${t.countsForCredVer}, ${t.versionNo})`;
}

export async function retireCredentialType(w: DbTransaction, code: string, versionNo: number): Promise<void> {
  await sqlOf(w)`update profile.credential_types set status = 'retired', retired_in_version = ${versionNo} where code = ${code} and status = 'active'`;
}

export async function slugsExisting(tx: DbTransaction): Promise<Set<string>> {
  const rows = await sqlOf(tx)<{ s: string }[]>`select slug as s from profile.fields union all select code from profile.credential_types`;
  return new Set(rows.map((r) => r.s));
}

/** A field still held as a current-practice field by an active practitioner (retirement prompts a replacement, §10.2). */
export async function fieldInUseCount(tx: DbTransaction, slug: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from profile.practitioner_fields pf join profile.fields f on f.id = pf.field_id
    where f.slug = ${slug} and pf.removed_at is null`;
  return rows[0]?.n ?? 0;
}

// ---- Registries and coverage --------------------------------------------------------------------------------------

export interface RegistryRow {
  readonly id: string;
  readonly name: string;
  readonly jurisdictionCode: string;
  readonly kind: 'api' | 'manual_lookup' | 'issuer_email' | 'verification_service';
  readonly adapterKey: string | null;
  readonly lookupUrl: string | null;
  readonly status: 'active' | 'degraded' | 'down' | 'retired';
  readonly statusChangedAt: Date;
  readonly requiresPaidContract: boolean;
  readonly lockVersion: number;
}

const registryRow = (r: Record<string, unknown>): RegistryRow => ({
  id: r['id'] as string,
  name: r['name'] as string,
  jurisdictionCode: r['jurisdiction_code'] as string,
  kind: r['kind'] as RegistryRow['kind'],
  adapterKey: r['adapter_key'] as string | null,
  lookupUrl: r['lookup_url'] as string | null,
  status: r['status'] as RegistryRow['status'],
  statusChangedAt: r['status_changed_at'] as Date,
  requiresPaidContract: r['requires_paid_contract'] as boolean,
  lockVersion: r['lock_version'] as number,
});

export async function listRegistries(tx: DbTransaction): Promise<RegistryRow[]> {
  return (await sqlOf(tx)`select * from profile.registries order by jurisdiction_code, name`).map(registryRow);
}

export async function findRegistry(tx: DbTransaction, id: string): Promise<RegistryRow | null> {
  const rows = await sqlOf(tx)`select * from profile.registries where id = ${id}`;
  return rows[0] ? registryRow(rows[0]) : null;
}

export async function upsertRegistry(w: DbTransaction, r: { id: string | null; name: string; jurisdictionCode: string; kind: string; adapterKey: string | null; lookupUrl: string | null; requiresPaidContract: boolean }): Promise<string> {
  const sql = sqlOf(w);
  if (r.id) {
    const rows = await sql<{ id: string }[]>`update profile.registries set name = ${r.name}, jurisdiction_code = ${r.jurisdictionCode}, kind = ${r.kind},
        adapter_key = ${r.adapterKey}, lookup_url = ${r.lookupUrl}, requires_paid_contract = ${r.requiresPaidContract} where id = ${r.id} and status <> 'retired' returning id`;
    return rows[0]?.id ?? '';
  }
  const rows = await sql<{ id: string }[]>`insert into profile.registries (name, jurisdiction_code, kind, adapter_key, lookup_url, requires_paid_contract)
    values (${r.name}, ${r.jurisdictionCode}, ${r.kind}, ${r.adapterKey}, ${r.lookupUrl}, ${r.requiresPaidContract}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function setRegistryStatus(w: DbTransaction, id: string, status: RegistryRow['status']): Promise<boolean> {
  const rows = await sqlOf(w)`update profile.registries set status = ${status}, status_changed_at = now() where id = ${id} and status <> ${status} and status <> 'retired' returning id`;
  return rows.length > 0;
}

export async function endCoverageForRegistry(w: DbTransaction, registryId: string): Promise<number> {
  const rows = await sqlOf(w)`update profile.registry_coverages set active_to = now(), is_default = false where registry_id = ${registryId} and active_to is null returning id`;
  return rows.length;
}

export async function defaultCoverageWithoutReplacement(tx: DbTransaction, registryId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`select count(*)::int as n from profile.registry_coverages c
    where c.registry_id = ${registryId} and c.is_default and c.active_to is null
      and not exists (select 1 from profile.registry_coverages o where o.credential_type_id = c.credential_type_id
                        and o.jurisdiction_code = c.jurisdiction_code and o.id <> c.id and o.active_to is null)`;
  return rows[0]?.n ?? 0;
}

export interface CoverageRow {
  readonly id: string;
  readonly credentialTypeId: string;
  readonly registryId: string | null;
  readonly jurisdictionCode: string;
  readonly method: 'registry_api' | 'registry_manual' | 'issuer_email' | 'document_review';
  readonly expectedTurnaroundHours: number | null;
  readonly isDefault: boolean;
}

const coverageRow = (r: Record<string, unknown>): CoverageRow => ({
  id: r['id'] as string,
  credentialTypeId: r['credential_type_id'] as string,
  registryId: r['registry_id'] as string | null,
  jurisdictionCode: r['jurisdiction_code'] as string,
  method: r['method'] as CoverageRow['method'],
  expectedTurnaroundHours: r['expected_turnaround_hours'] as number | null,
  isDefault: r['is_default'] as boolean,
});

export async function listCoverage(tx: DbTransaction): Promise<CoverageRow[]> {
  return (await sqlOf(tx)`select * from profile.registry_coverages where active_to is null order by jurisdiction_code`).map(coverageRow);
}

/** Coverage resolution (11 §4.3 item 1): the default row for (type, jurisdiction), else the country-level row. */
export async function resolveCoverage(tx: DbTransaction, credentialTypeId: string, jurisdiction: string | null): Promise<CoverageRow | null> {
  if (jurisdiction === null) return null;
  const country = jurisdiction.slice(0, 2);
  const rows = await sqlOf(tx)`select * from profile.registry_coverages where credential_type_id = ${credentialTypeId} and active_to is null
      and jurisdiction_code in (${jurisdiction}, ${country}) order by (jurisdiction_code = ${jurisdiction}) desc, is_default desc limit 1`;
  return rows[0] ? coverageRow(rows[0]) : null;
}

export async function upsertCoverage(w: DbTransaction, c: { credentialTypeId: string; registryId: string | null; jurisdictionCode: string; method: string; expectedTurnaroundHours: number | null; isDefault: boolean }): Promise<string> {
  const sql = sqlOf(w);
  if (c.isDefault) {
    await sql`update profile.registry_coverages set is_default = false where credential_type_id = ${c.credentialTypeId} and jurisdiction_code = ${c.jurisdictionCode} and active_to is null`;
  }
  const existing = await sql<{ id: string }[]>`select id from profile.registry_coverages where credential_type_id = ${c.credentialTypeId} and jurisdiction_code = ${c.jurisdictionCode}
      and coalesce(registry_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${c.registryId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`;
  if (existing[0]) {
    await sql`update profile.registry_coverages set method = ${c.method}, expected_turnaround_hours = ${c.expectedTurnaroundHours}, is_default = ${c.isDefault}, active_to = null where id = ${existing[0].id}`;
    return existing[0].id;
  }
  const rows = await sql<{ id: string }[]>`insert into profile.registry_coverages (credential_type_id, registry_id, jurisdiction_code, method, expected_turnaround_hours, is_default)
    values (${c.credentialTypeId}, ${c.registryId}, ${c.jurisdictionCode}, ${c.method}, ${c.expectedTurnaroundHours}, ${c.isDefault}) returning id`;
  return (rows[0] as { id: string }).id;
}
