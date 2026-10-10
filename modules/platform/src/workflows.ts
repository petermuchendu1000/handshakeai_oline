/**
 * Module 26's registered flows, in the shape the jobs route's `workflowRunners` map takes (the same shape 22
 * Communications uses): `(correlationId) => Promise<unknown>` once the composition root has bound the runtime.
 *
 * Only `platform.execute_retention` needs one: 26 §4.7's sweep calls every module's erase function, and holding
 * one transaction across all of them would let a late failure roll back deletions whose receipts were already
 * written. `flows/retention.ts` runs one bounded group of batches per transaction instead.
 */
import { executeRetentionFlow, type RetentionFlowOutcome, type RetentionFlowRuntime } from './flows/retention';

export interface PlatformRuntime {
  readonly retention: RetentionFlowRuntime;
}

export const workflows = {
  'platform.execute_retention': (rt: PlatformRuntime): Promise<RetentionFlowOutcome> => executeRetentionFlow(rt.retention),
} as const;

export type PlatformWorkflowName = keyof typeof workflows;
