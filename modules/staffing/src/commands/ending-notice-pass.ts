/**
 * The three bookkeeping steps of one IssueEndingNoticesWorkflow pass (14 §4.10, §7 `staffing.issue_ending_notices`,
 * `35` R-134), each its own command so the flow can open ONE SHORT TRANSACTION PER STEP (00 §10, 26 §4.6) rather
 * than hold every notice of every batch open in a single one:
 *
 *   BeginEndingNoticeBatch   `approved` | `partially_blocked` → `issuing`, so an interrupted pass is resumable
 *   BlockEndingNotice        `pending` → `blocked` with the refusal's code (§4.10 item 3; X8, AP11)
 *   SettleEndingNoticeBatch  `issuing` → `issued` | `partially_blocked`, once every pending notice has had its turn
 *
 * `staffing.IssueEndingNotice` is the fourth step and the only consequential one: it records the per-notice
 * Decision Record, starts SLA-NOTICE and moves the placement. These three record no Decision Record because they
 * decide nothing about a practitioner — they are the batch's own progress, and the batch's approval DR already
 * authorises the issuing (`ck_ending_notice_batches__approved`).
 *
 * `BlockEndingNotice` has to be a command of its own because a command's refusal ROLLS ITS TRANSACTION BACK
 * (`db.transaction` turns `!ok` into a rollback): outside a transaction a flow cannot both fail to issue a notice
 * and record why on it, which is what `_endings.ts`'s in-command pass could do only because it never left one.
 */
import { defineCommand, ERROR_CODE_PATTERN, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { batchStatusAfter, PASSABLE_BATCH_STATUSES } from '../domain/endings';
import { STAFFING_ERRORS } from '../domain/errors';
import { findBatch, noticesWhere, setBatchStatus, setNoticeStatus } from '../infra/endings-repo';

const passable: readonly string[] = PASSABLE_BATCH_STATUSES;

/**
 * Claims the batch for this pass. A batch that is no longer passable (cancelled, or already `issued` by the pass
 * that ran while this one was listing its work) is reported as it stands rather than refused: the flow skips it and
 * goes on to the next lab's batch.
 */
export const BeginEndingNoticeBatch = defineCommand({
  name: 'staffing.BeginEndingNoticeBatch',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ status: z.string(), begun: z.boolean() }),
  consequential: false,
  commitments: ['C2'],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const batch = await ctx.asWriter('staffing', (w) => findBatch(w, input.batchId, true));
    if (!batch) return fail(STAFFING_ERRORS.notFound);
    if (!passable.includes(batch.status)) return ok({ status: batch.status, begun: false });
    if (batch.status === 'issuing') return ok({ status: 'issuing', begun: false });
    const moved = await ctx.asWriter('staffing', (w) => setBatchStatus(w, batch.id, ['approved', 'partially_blocked'], 'issuing'));
    if (!moved) return fail(STAFFING_ERRORS.conflict);
    return ok({ status: 'issuing', begun: true });
  },
});

/**
 * Records a refused notice as `blocked` with the code that refused it (§4.10 item 3): A-10 lists it with retry, the
 * practitioner is told nothing, and the batch settles to `partially_blocked`. Nothing is ever sent with a wrong or
 * missing number (X8). The notice's terms are untouched — only `status` and `blocked_error_code` move, which is
 * what `staffing.ending_notices_guard()` allows from `pending`.
 */
export const BlockEndingNotice = defineCommand({
  name: 'staffing.BlockEndingNotice',
  input: z.object({ endingNoticeId: z.uuid(), errorCode: z.string().regex(ERROR_CODE_PATTERN).max(100) }),
  output: z.object({ blocked: z.boolean() }),
  consequential: false,
  commitments: ['C2'],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const blocked = await ctx.asWriter('staffing', (w) => setNoticeStatus(w, input.endingNoticeId, ['pending'], 'blocked', input.errorCode));
    // Not pending any more: a concurrent pass issued or withdrew it. Nothing to record, and nothing wrong.
    return ok({ blocked });
  },
});

/**
 * Closes the pass over a batch: `issued` when every notice landed, `partially_blocked` when any is blocked, and
 * `issuing` left alone when notices are still pending (the next pass picks them up). The counts are read back from
 * the notices rather than carried by the caller, so the batch's status always matches its own rows.
 */
export const SettleEndingNoticeBatch = defineCommand({
  name: 'staffing.SettleEndingNoticeBatch',
  input: z.object({ batchId: z.uuid() }),
  output: z.object({ status: z.string(), issued: z.number().int(), blocked: z.number().int(), pending: z.number().int() }),
  consequential: false,
  commitments: ['C2'],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const batch = await ctx.asWriter('staffing', (w) => findBatch(w, input.batchId, true));
    if (!batch) return fail(STAFFING_ERRORS.notFound);
    const notices = await ctx.asWriter('staffing', (w) => noticesWhere(w, { batchId: batch.id }));
    const counts = {
      issued: notices.filter((n) => n.status === 'issued' || n.status === 'effective').length,
      blocked: notices.filter((n) => n.status === 'blocked').length,
      pending: notices.filter((n) => n.status === 'pending').length,
    };
    if (batch.status !== 'issuing') return ok({ status: batch.status, ...counts });
    const next = batchStatusAfter(notices.map((n) => n.status));
    if (next === 'issuing') return ok({ status: 'issuing', ...counts });
    const moved = await ctx.asWriter('staffing', (w) => setBatchStatus(w, batch.id, ['issuing'], next));
    if (!moved) return fail(STAFFING_ERRORS.conflict);
    return ok({ status: next, ...counts });
  },
});
