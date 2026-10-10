/**
 * 26's kernel functions and tables 20 reads or calls in its own transaction: file registration for artefacts and
 * exports (26 §4.3), the signing-key registry (R-079), and the SLA breach check through `platform.rv_sla_clock_history`
 * (20 §8.2; a missing view fails the check, never passes it).
 */
import type { DbTransaction } from '@pantheons/kernel';
import { safeCount } from './computations';
import { iso, sql } from './sql';

export interface StoredFile {
  readonly fileId: string;
  readonly objectPath: string;
}

/** RegisterUpload + FinaliseUpload as writer_ledger for a file the caller has already written to storage. */
export async function registerFile(
  w: DbTransaction,
  f: { bucket: 'public-assets' | 'ledger-exports'; ownerType: string; ownerId: string; labOrgId: string | null; mime: string; extension: string; sizeBytes: number; sha256: string },
): Promise<StoredFile> {
  const scope = f.bucket === 'public-assets' ? 'public' : 'tenant';
  const classification = f.bucket === 'public-assets' ? 'public' : 'tenant_confidential';
  const rows = await sql(w)<{ file_id: string; object_path: string }[]>`select file_id, object_path from platform.register_upload(
      p_bucket => ${f.bucket}, p_path_scope => ${scope}, p_owner_module => 'ledger', p_owner_type => ${f.ownerType}, p_owner_id => ${f.ownerId},
      p_classification => ${classification}, p_declared_mime_type => ${f.mime}, p_declared_size_bytes => ${f.sizeBytes},
      p_max_size_bytes => ${20 * 1024 * 1024}, p_lab_org_id => ${f.labOrgId}, p_extension => ${f.extension})`;
  const r = rows[0]!;
  return { fileId: r.file_id, objectPath: r.object_path };
}

export async function finaliseFile(w: DbTransaction, fileId: string, sizeBytes: number, sha256: string, mime: string): Promise<void> {
  await sql(w)`select platform.finalise_upload(${fileId}, ${sizeBytes}, ${sha256}, ${mime})`;
}

export async function fileLocation(tx: DbTransaction, fileId: string): Promise<{ bucket: string; objectPath: string } | null> {
  const rows = await sql(tx)<{ bucket: string; object_path: string }[]>`select bucket, object_path from platform.files where id = ${fileId}`;
  return rows[0] ? { bucket: rows[0].bucket, objectPath: rows[0].object_path } : null;
}

export interface SigningKeyRow {
  key_ref: string;
  purpose: string;
  status: string;
  compromised_at: string | null;
}

export async function listArtifactKeys(tx: DbTransaction): Promise<SigningKeyRow[]> {
  const rows = await sql(tx)<SigningKeyRow[]>`select key_ref, purpose, status, compromised_at from platform.signing_keys where purpose = 'artifact' order by key_ref`;
  return rows.map((r) => ({ ...r, compromised_at: iso(r.compromised_at) }));
}

/**
 * Breaches in [start, end] without an explanation, read from 26's reporting view. Null when the view cannot be read
 * (missing until 26 ships it): the freeze checklist item then stays false.
 */
export async function unexplainedBreaches(tx: DbTransaction, start: string, end: string, asOf: string): Promise<number | null> {
  return safeCount(
    tx,
    `select count(*)::int as n from platform.rv_sla_clock_history h
      where h.breached_at is not null and h.breached_at >= $1::date and h.breached_at < ($2::date + 1) and h.breached_at <= $3::timestamptz
        and not coalesce(h.breach_explained, false)`,
    [start, end, asOf],
  );
}
