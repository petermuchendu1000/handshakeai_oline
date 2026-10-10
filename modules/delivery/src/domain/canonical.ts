/**
 * Canonical JSON and the batch MANIFEST / SHA256SUMS (21 §2.3, §4.3). The manifest bytes are canonical (sorted keys,
 * no insignificant whitespace) so the Ed25519 signature over them is reproducible, and SHA256SUMS is the
 * `sha256sum`-compatible list of object hashes. Everything here is pure.
 */
import { sha256Hex } from './crypto';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function sha256OfCanonical(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

export interface ManifestFile {
  readonly path: string;
  readonly role: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly rows: number | null;
  readonly schemaVersion: string | null;
  readonly encryption: string;
}

export interface ManifestInput {
  readonly batchRef: string;
  readonly batchId: string;
  readonly projectId: string;
  readonly labOrgId: string;
  readonly schemaVersion: string;
  readonly createdAt: string;
  readonly datasheetSha256: string;
  readonly signingKeyRef: string;
  readonly files: readonly ManifestFile[];
}

/** The canonical MANIFEST.json object (21 §2.3). Keys are sorted by `canonicalJson` at signing time. */
export function buildManifest(input: ManifestInput): Record<string, unknown> {
  return {
    batch_ref: input.batchRef,
    batch_id: input.batchId,
    project_id: input.projectId,
    lab_org_id: input.labOrgId,
    schema_version: input.schemaVersion,
    created_at: input.createdAt,
    datasheet_sha256: input.datasheetSha256,
    signing_key_ref: input.signingKeyRef,
    files: [...input.files]
      .sort((a, b) => (a.path < b.path ? -1 : 1))
      .map((f) => ({ path: f.path, role: f.role, sha256: f.sha256, size_bytes: f.sizeBytes, rows: f.rows, schema_version: f.schemaVersion, encryption: f.encryption })),
  };
}

/** `sha256sum`-compatible text: `<hex>  <path>\n`, two spaces, paths sorted (21 §2.3). */
export function sha256sums(files: readonly ManifestFile[]): string {
  return [...files]
    .sort((a, b) => (a.path < b.path ? -1 : 1))
    .map((f) => `${f.sha256}  ${f.path}`)
    .join('\n')
    .concat('\n');
}
