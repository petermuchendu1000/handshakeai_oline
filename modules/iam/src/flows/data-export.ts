/**
 * `DataExportWorkflow` (10 §4.8, §7 `iam.data_export`): the runner behind the 48-hour promise (C15, I-10-16).
 *
 * It is a **flow**, not a command, for the reason every cross-module sweep in this build is one (26 §4.6,
 * 37 §8): it calls fifteen other modules' export queries and then writes an object to a bucket. Holding one
 * transaction across all of that would mean a failure in the last exporter rolling back the `preparing` status
 * of the first step, and an object written to storage with no row to say it exists. Each step is its own short
 * transaction instead.
 *
 * Four rules it keeps, each from the promise it serves:
 *
 *   1. **A registered exporter that fails blocks `ready`** (10 §4.8 item 1). The promise is about the *whole*
 *      archive, so a missing part is a missed promise, not a smaller download. `EXPORTER_MODULES` is code, so
 *      a module that is simply not wired fails the run rather than quietly dropping out of the archive.
 *   2. **The archive is built before anything is registered.** The bytes and their checksum exist first, so the
 *      `platform.files` row is created with the real size and finalised with the real sha256.
 *   3. **No storage port, no `ready`.** `ArchiveStorePort` is the only thing that can put the bytes in the
 *      bucket; without it the run fails with `archive_store_unavailable`. Reporting `ready` for an archive that
 *      was never written is the one outcome C15 cannot tolerate — the person would be handed a dead link and
 *      told their data was waiting.
 *   4. **The attempt counter decides when to stop.** Under `iam.data_export_max_attempts` a failure leaves the
 *      request `failed` so the next sweep retries it; at the limit it stays `failed` and E-49 shows the honest
 *      state with a route to a person (E-53), never a silently extended deadline.
 */
import { ok, type Result } from '@pantheons/kernel';
import { MarkDataExportFailed, MarkDataExportReady, RegisterDataExportFile, StartDataExport } from '../commands/data-export';
import { archiveEntries, buildZipArchive } from '../domain/archive';
import { EXPORTER_MODULES, type ExporterModule } from '../domain/registries';
import type { IamRuntime } from './runtime';

/** Where the archive bytes go. 26 owns the Storage admin key (ADR-0016), so the port is supplied, not built. */
export interface ArchiveStorePort {
  put(location: { readonly bucket: string; readonly objectPath: string }, body: Uint8Array, contentType: string): Promise<Result<void>>;
}

/**
 * One module's part of the archive. The composition root binds these, because a flow may not import another
 * module's query descriptor (00 §4) — the same shape 26's release workflow uses for its per-module catalogues.
 */
export interface RegisteredExporter {
  readonly module: ExporterModule;
  run(practitionerId: string, correlationId: string): Promise<Result<{ readonly parts: unknown; readonly fileIds?: readonly string[] }>>;
}

export interface DataExportWorkflowRuntime extends IamRuntime {
  readonly exporters?: readonly RegisteredExporter[] | undefined;
  readonly archiveStore?: ArchiveStorePort | undefined;
}

/** One archive may not exceed this; a bigger one is a failure with a stated code, never a truncated export. */
export const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;
/** How many requests one sweep prepares. Each is a separate claim, so a crash loses at most one. */
export const MAX_REQUESTS_PER_RUN = 5;

export interface DataExportRunOutcome {
  readonly requestsStarted: number;
  readonly requestsReady: number;
  readonly requestsFailed: number;
  readonly failures: readonly { readonly requestId: string; readonly failureCode: string }[];
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * One request, from `preparing` to `ready` or `failed`. Returns the failure code, or null when the archive is
 * ready. Every exit either marks the request or says why it could not be marked — a request left silently in
 * `preparing` would sit until its promise expired with nobody told.
 */
async function prepareOne(
  rt: DataExportWorkflowRuntime,
  correlationId: string,
  request: { readonly requestId: string; readonly practitionerId: string | null; readonly requestedAt: string },
): Promise<string | null> {
  const system = { kind: 'system' as const, userId: null, job: 'iam.data_export' as const, correlationId, locale: 'en', timeZone: 'UTC' };

  const store = rt.archiveStore;
  if (store === undefined) return 'archive_store_unavailable';
  if (request.practitionerId === null) return 'no_practitioner_record';
  const exporters = rt.exporters ?? [];

  // 1. Every registered exporter, in the registry's order so the archive is the same shape every time.
  const parts: { module: string; json: string; fileIds: readonly string[] }[] = [];
  for (const module of EXPORTER_MODULES) {
    const exporter = exporters.find((e) => e.module === module);
    if (exporter === undefined) return `exporter_not_registered:${module}`;
    const part = await exporter.run(request.practitionerId, correlationId);
    if (!part.ok) return `exporter_failed:${module}`;
    parts.push({
      module,
      json: `${JSON.stringify(part.value.parts ?? {}, null, 2)}\n`,
      fileIds: part.value.fileIds ?? [],
    });
  }

  // 2. The bytes and their checksum, before any row claims they exist.
  const bytes = buildZipArchive(archiveEntries({ requestRef: request.requestId, requestedAt: request.requestedAt, parts }));
  if (bytes.byteLength > MAX_ARCHIVE_BYTES) return 'archive_too_large';
  const sha256 = await sha256Hex(bytes);

  // 3. The file row, then the object, then `ready`.
  const file = await rt.command(RegisterDataExportFile, system, { requestId: request.requestId, sizeBytes: bytes.byteLength, maxSizeBytes: MAX_ARCHIVE_BYTES });
  if (!file.ok) return `register_failed:${file.error.code}`;
  const written = await store.put({ bucket: file.value.bucket, objectPath: file.value.objectPath }, bytes, 'application/zip');
  if (!written.ok) return 'archive_write_failed';
  const ready = await rt.command(MarkDataExportReady, system, {
    requestId: request.requestId,
    fileId: file.value.fileId,
    fileSha256: sha256,
    fileSizeBytes: bytes.byteLength,
  });
  return ready.ok ? null : `mark_ready_failed:${ready.error.code}`;
}

/**
 * The sweep: claim startable requests one at a time and prepare each. Event-driven start (`iam.data_export.requested`
 * on queue `iam-after-commit`) replaces the claim when 26 ships the queue; the claim stays as the backstop
 * either way, because a promise that depends on a single delivery is not a promise.
 */
export async function runDataExportWorkflow(rt: DataExportWorkflowRuntime, correlationId: string): Promise<Result<DataExportRunOutcome>> {
  const system = { kind: 'system' as const, userId: null, job: 'iam.data_export' as const, correlationId, locale: 'en', timeZone: 'UTC' };
  const failures: { requestId: string; failureCode: string }[] = [];
  let requestsStarted = 0;
  let requestsReady = 0;
  let requestsFailed = 0;
  // Every request this run has claimed. A failed one stays startable (that is the retry), so without this the
  // claim — ordered by `due_at` — hands back the request that just failed and the sweep spends the whole
  // `iam.data_export_max_attempts` budget on one transient cause instead of leaving the retry to the next run.
  const attempted: string[] = [];

  for (let i = 0; i < MAX_REQUESTS_PER_RUN; i += 1) {
    const started = await rt.command(StartDataExport, system, { excludeRequestIds: [...attempted] });
    if (!started.ok) return started;
    const { requestId, practitionerId, requestedAt } = started.value;
    if (!started.value.started || requestId === null || requestedAt === null) break;
    requestsStarted += 1;
    attempted.push(requestId);

    const failureCode = await prepareOne(rt, correlationId, { requestId, practitionerId, requestedAt });
    if (failureCode === null) {
      requestsReady += 1;
      continue;
    }
    failures.push({ requestId, failureCode });
    // `failed` is the state the person sees and the next sweep retries from; a failure we cannot even record
    // is reported in the outcome rather than swallowed.
    const marked = await rt.command(MarkDataExportFailed, system, { requestId, failureCode: failureCode.slice(0, 100) });
    if (marked.ok && marked.value.failed) requestsFailed += 1;
  }

  return ok({ requestsStarted, requestsReady, requestsFailed, failures });
}
