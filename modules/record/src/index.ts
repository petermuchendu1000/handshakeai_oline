/**
 * @pantheons/record: module 19. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/record, never this package.
 *
 * What the composition root wires:
 *   commands       every command definition, run through `executeCommand` inside `db.withActor`
 *   queries        every query implementation, registered in the kernel QueryRegistry
 *   subscribers    `subscribe(...)` registrations for platform.deliver_event
 *   jobs           schedules and the command each job runs as `systemActor(jobName)`
 *   configureRecord the ports (ArtifactSigner, RandomSource, TokenCipher, PdfRenderer, RecordDocumentStore)
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export { configureRecord, recordPorts } from './infra/runtime';
export type { RecordPorts, TokenCipher, RecordDocumentStore } from './domain/ports';
export { RECORD_ERRORS } from './domain/errors';
export { recordSnapshotHtml, letterHtml } from './domain/print';
export { displayCode, normaliseCode } from './domain/verify';
