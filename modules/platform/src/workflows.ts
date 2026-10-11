/**
 * Module 26's registered flows, in the shape the jobs route's `workflowRunners` map takes (the same shape 22
 * Communications uses): `(correlationId) => Promise<unknown>` once the composition root has bound the runtime.
 *
 * Two kinds of work need one, for the same reason: both call across modules, and neither may hold one
 * transaction while doing it.
 *
 *  - `platform.execute_retention`: 26 §4.7's sweep calls every module's erase function, and one transaction
 *    across all of them would let a late failure roll back deletions whose receipts were already written.
 *    `flows/retention.ts` runs one bounded group of batches per transaction instead.
 *
 *  - `platform.release_preflight` / `platform.release_sync`: the two-phase release (ADR-0032) validates every
 *    module's catalogue before the traffic switch and applies them after it. Nothing had ever run the sync, so
 *    a fresh production deploy had no notification templates, no contact routes and no schedules at all.
 */
import { runReleasePreflight, runReleaseSync, type ReleaseOutcome, type ReleaseRuntime } from './flows/release';
import { executeRetentionFlow, type RetentionFlowOutcome, type RetentionFlowRuntime } from './flows/retention';

export interface PlatformRuntime {
  readonly retention: RetentionFlowRuntime;
  /**
   * The release catalogues, in order, bound by the composition root — it holds the registry, and a command may
   * not import another module's command (00 §4). `flows/release.ts` owns the order, the stop-on-failure rule
   * and the report; the steps themselves are each module's own sync command.
   */
  readonly release: ReleaseRuntime;
}

export const workflows = {
  'platform.execute_retention': (rt: PlatformRuntime): Promise<RetentionFlowOutcome> => executeRetentionFlow(rt.retention),
  'platform.release_preflight': (rt: PlatformRuntime): Promise<ReleaseOutcome> => runReleasePreflight(rt.release),
  'platform.release_sync': (rt: PlatformRuntime): Promise<ReleaseOutcome> => runReleaseSync(rt.release),
} as const;

export type PlatformWorkflowName = keyof typeof workflows;
