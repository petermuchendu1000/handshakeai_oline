/**
 * @pantheons/vetting: module 12. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/vetting, never this package.
 *
 *   commands, queries   run through executeCommand / the QueryRegistry
 *   subscribers, jobs   for platform.deliver_event and /api/jobs (flowJobs need the flow hook, see jobs.ts)
 *   flows               application services for the Server Actions (apply, screening, AI summaries)
 */
import 'server-only';
export { manifest } from './manifest';
export * from './registry';
// Named again here so the runtime surface the composition root needs is visible at the package entry point, not
// only through `export *` (registry.ts re-exports flows/runtime and flows/jobs).
export { configureVetting, unavailableBotCheck, unavailableTextGeneration, unconfiguredScheduling, unconfiguredScreeningRoom, type VettingPorts, type VettingRuntime } from './flows/runtime';
export { runFlowJob } from './flows/jobs';
