/**
 * Publication rendering (20 §4.5, §4.6): builds the public figures from a freeze's values and their public verdicts,
 * writes the CSV, snapshot JSON and signature artefacts to the public store, and re-hashes them against the freeze's
 * `public_snapshot_sha256` (LED-11). Shared by the `renderPublication` subscriber and `renderRestatement`.
 */
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { canonicalSnapshot, type SnapshotCell } from '../../domain/canonical';
import { toCsv, type CsvRow } from '../../domain/csv';
import { LEDGER_ERRORS } from '../../domain/errors';
import { listComputations, listValuesOfComputations, type ValueRow } from '../../infra/computations';
import { findFreeze } from '../../infra/freezes';
import { finaliseFile, registerFile } from '../../infra/platform';
import { findDefinition, findVersion } from '../../infra/registry';
import { insertArtifact, insertPublished, updatePublication, type PublicationRow } from '../../infra/publications';
import { ledgerPorts, sha256Hex } from '../../infra/runtime';
import { fail } from '../_support';

export interface PublicCell extends ValueRow {
  metricKey: string;
  slug: string;
  versionNo: number;
  unitLabel: string;
}

/** Freeze (or restatement) values with their public verdict and the metric's public text. */
export async function freezePublicValues(ctx: CommandContext, freezeId: string, runKinds: readonly string[]): Promise<PublicCell[]> {
  const freeze = await findFreeze(ctx.tx, freezeId);
  if (!freeze || !freeze.current_run_id) return [];
  const computations = await listComputations(ctx.tx, { runId: freeze.current_run_id, kinds: runKinds, limit: 2000 });
  const values = await listValuesOfComputations(ctx.tx, computations.map((c) => c.id));
  const out: PublicCell[] = [];
  for (const v of values) {
    const metric = await findDefinition(ctx.tx, v.metric_definition_id);
    const version = await findVersion(ctx.tx, v.definition_version_id);
    if (!metric || !version) continue;
    if (!version.audiences.includes('public_quarterly')) continue;
    out.push({ ...v, metricKey: metric.key, slug: metric.slug, versionNo: version.version_no, unitLabel: version.unit_label });
  }
  return out;
}

export function csvRowOf(c: PublicCell, state: string, restatedFrom: string | null): CsvRow {
  const published = state === 'published';
  return {
    metric_key: c.metricKey, version_no: c.versionNo, scope_type: c.scope_type, scope_key: c.scope_key, period_type: c.period_type,
    period_start: c.period_start, period_end: c.period_end, component: c.component, value: published ? (c.value_int ?? c.value_dec) : null,
    currency: published ? c.currency : null, unit: c.unitLabel, n: published ? c.n : null, state, as_of: c.as_of, definition_url: `/ledger/${c.slug}`, restated_from: restatedFrom,
  };
}

export function snapshotCellOf(c: PublicCell, published: boolean): SnapshotCell {
  return { metric_key: c.metricKey, scope_type: c.scope_type, scope_key: c.scope_key, component: c.component, period_start: c.period_start, value_int: published ? c.value_int : null, value_dec: published ? c.value_dec : null, n: published ? c.n : null };
}

export interface RenderOutcome {
  readonly csvFileId: string;
  readonly snapshotFileId: string;
  readonly signatureFileId: string;
  readonly publicSnapshotSha256: string;
}

/**
 * Writes the published_figures rows and the artefacts for a revision, verifies the hash, and signs the manifest.
 * `cells` are the public cells already paired with their verdict state.
 */
export async function renderRevision(
  ctx: CommandContext,
  w: DbTransaction,
  publication: PublicationRow,
  revisionNo: number,
  cells: readonly { cell: PublicCell; state: 'published' | 'suppressed' | 'not_applicable' | 'restated'; suppressionReason: string | null; supersedesId: string | null; restatementId: string | null }[],
  expectedPublicHash: string | null,
): Promise<Result<RenderOutcome>> {
  const ports = ledgerPorts();
  if (!ports.store) return fail(LEDGER_ERRORS.storeUnavailable);
  for (const c of cells) {
    await insertPublished(w, {
      publicationId: publication.id, revisionNo, metricId: c.cell.metric_definition_id, versionId: c.cell.definition_version_id, metricValueId: c.cell.id,
      scopeType: c.cell.scope_type, scopeKey: c.cell.scope_key, periodType: c.cell.period_type, periodStart: c.cell.period_start, periodEnd: c.cell.period_end,
      asOf: c.cell.as_of, component: c.cell.component, state: c.state, suppressionReason: c.suppressionReason,
      valueInt: c.state === 'published' ? c.cell.value_int : null, valueDec: c.state === 'published' ? c.cell.value_dec : null,
      currency: c.state === 'published' ? c.cell.currency : null, ciLow: c.state === 'published' ? c.cell.ci_low_dec : null,
      ciHigh: c.state === 'published' ? c.cell.ci_high_dec : null, n: c.state === 'published' ? c.cell.n : null, supersedesId: c.supersedesId, restatementId: c.restatementId,
    });
  }
  const snapshotJson = canonicalSnapshot(cells.filter((c) => c.state === 'published').map((c) => snapshotCellOf(c.cell, true)));
  const publicHash = await sha256Hex(snapshotJson);
  if (expectedPublicHash !== null && publicHash !== expectedPublicHash) return fail({ ...LEDGER_ERRORS.publicationHashMismatch, details: { expected: expectedPublicHash, got: publicHash } });
  const csv = toCsv(cells.map((c) => csvRowOf(c.cell, c.state, c.supersedesId)));
  const prefix = `public/ledger/${publication.quarter}/r${revisionNo}`;
  const csvFileId = await store(ctx, w, publication, revisionNo, 'csv', `${prefix}/ledger-${publication.quarter}-r${revisionNo}.csv`, new TextEncoder().encode(csv), 'text/csv', 'csv');
  const snapshotFileId = await store(ctx, w, publication, revisionNo, 'snapshot_json', `${prefix}/snapshot.json`, new TextEncoder().encode(snapshotJson), 'application/json', 'json');
  const manifest = `${await sha256Hex(csv)}  ledger-${publication.quarter}-r${revisionNo}.csv\n${publicHash}  snapshot.json\n`;
  const signed = await ports.signer.sign('artifact', manifest);
  const sigBytes = new TextEncoder().encode(`${manifest}\n-----SIGNATURE ${signed.keyRef}-----\n${signed.signature}\n`);
  const signatureFileId = await store(ctx, w, publication, revisionNo, 'signature', `${prefix}/SHA256SUMS.sig`, sigBytes, 'text/plain', 'sig', signed.keyRef);
  return ok({ csvFileId, snapshotFileId, signatureFileId, publicSnapshotSha256: publicHash });
}

async function store(
  ctx: CommandContext,
  w: DbTransaction,
  publication: PublicationRow,
  revisionNo: number,
  kind: 'csv' | 'method_pdf' | 'snapshot_json' | 'signature',
  _path: string,
  body: Uint8Array,
  mime: string,
  extension: string,
  signingKeyRef: string | null = null,
): Promise<string> {
  const ports = ledgerPorts();
  const sha = await sha256Hex(body);
  const f = await registerFile(w, { bucket: 'public-assets', ownerType: `publication_${kind}`, ownerId: publication.id, labOrgId: null, mime, extension, sizeBytes: body.byteLength, sha256: sha });
  await ports.store!.put('public-assets', f.objectPath, body, mime);
  await finaliseFile(w, f.fileId, body.byteLength, sha, mime);
  await insertArtifact(w, { publicationId: publication.id, revisionNo, kind, signingKeyRef, fileId: f.fileId, sha256: sha });
  return f.fileId;
}

/** Marks a publication ready after a successful render (20 §3.6). */
export async function markReady(ctx: CommandContext, publicationId: string): Promise<Result<PublicationRow>> {
  return ctx.asWriter('ledger', async (w) => {
    const updated = await updatePublication(w, publicationId, ['preparing'], { status: 'ready' });
    return updated ? ok(updated) : fail(LEDGER_ERRORS.conflict);
  });
}
