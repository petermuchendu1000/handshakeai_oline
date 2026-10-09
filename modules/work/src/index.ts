/**
 * @pantheons/work: module 15. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/work, never this package.
 *
 * What the composition root wires:
 *   commands       every command definition, run through `executeCommand` inside `db.withActor`
 *   queries        every query implementation, registered in the kernel QueryRegistry
 *   subscribers    `subscribe(...)` registrations for platform.deliver_event
 *   jobs           schedules and the command each job runs as `systemActor(jobName)`
 *   flags          declared flag defaults (fail closed when a flag has no row)
 * The pure workspace code the browser shares (plugins, JCS, policy) is `@pantheons/work/client`.
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export { WORK_ERRORS } from './domain/errors';
