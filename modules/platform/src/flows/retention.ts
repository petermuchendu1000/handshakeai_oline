/**
 * `ExecuteRetentionWorkflow` as a flow (26 §4.7, 31 §9.3). The jobs route now refuses a `kind: 'workflow'` job
 * with no registered flow, which is the right failure: before that, `platform.execute_retention` returned 200
 * while running a cross-module deletion sweep **inside a single transaction** — one long-held transaction over
 * every module's erase function, where a failure in the last batch rolled back deletions the earlier batches had
 * already reported in their receipts.
 *
 * The flow fixes that by shape: one `platform.ExecuteRetention` command call per bounded group of batches, each
 * in its own short transaction, so a batch that commits stays committed and its receipt stays true. Receipts are
 * append-only facts (CLAUDE.md principle 2); they must never be rolled back by work that came after them.
 */
import type { Result } from '@pantheons/kernel';

export interface RetentionFlowRuntime {
  /** Runs `platform.ExecuteRetention` for one bounded group of batches, in its own transaction. */
  executeRetention(input: { asOf: string; maxBatches: number }): Promise<Result<RetentionPass>>;
  readonly now: () => string;
}

export interface RetentionPass {
  readonly asOf: string;
  readonly batches: readonly {
    readonly categoryCode: string;
    readonly ownerModule: string;
    readonly targetName: string;
    readonly outcome: 'erased' | 'held' | 'nothing_due' | 'not_installed';
    readonly candidateCount: number;
    readonly heldCount: number;
    readonly receiptId: string | null;
    readonly eventEmitted: boolean;
  }[];
  readonly lagDays: number;
  readonly lagExceeded: boolean;
}

export interface RetentionFlowOutcome {
  readonly asOf: string;
  readonly passes: number;
  readonly erasedBatches: number;
  readonly heldBatches: number;
  readonly notInstalled: string[];
  readonly receiptIds: string[];
  readonly lagDays: number;
  /** True when the oldest due item is older than `platform.retention_max_lag_days` (C15's internal metric). */
  readonly lagExceeded: boolean;
  readonly errorCode: string | null;
}

/** Batches per transaction: small enough that one failure loses little, large enough to finish a nightly run. */
export const BATCHES_PER_PASS = 10;
export const MAX_PASSES = 20;

export async function executeRetentionFlow(rt: RetentionFlowRuntime): Promise<RetentionFlowOutcome> {
  const asOf = rt.now();
  let passes = 0;
  let erasedBatches = 0;
  let heldBatches = 0;
  let lagDays = 0;
  let lagExceeded = false;
  const notInstalled = new Set<string>();
  const receiptIds: string[] = [];

  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const result = await rt.executeRetention({ asOf, maxBatches: BATCHES_PER_PASS });
    if (!result.ok) {
      return { asOf, passes, erasedBatches, heldBatches, notInstalled: [...notInstalled], receiptIds, lagDays, lagExceeded, errorCode: result.error.code };
    }
    passes += 1;
    lagDays = result.value.lagDays;
    lagExceeded = result.value.lagExceeded;
    for (const batch of result.value.batches) {
      if (batch.outcome === 'erased') erasedBatches += 1;
      if (batch.outcome === 'held') heldBatches += 1;
      if (batch.outcome === 'not_installed') notInstalled.add(`${batch.ownerModule}.${batch.targetName}`);
      if (batch.receiptId !== null) receiptIds.push(batch.receiptId);
    }
    // A pass that erased nothing and deferred nothing means nothing is due: stop rather than spin.
    const didWork = result.value.batches.some((b) => b.outcome === 'erased' || b.outcome === 'held');
    if (!didWork) break;
  }

  return { asOf, passes, erasedBatches, heldBatches, notInstalled: [...notInstalled], receiptIds, lagDays, lagExceeded, errorCode: null };
}
