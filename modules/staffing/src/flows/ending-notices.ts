/**
 * `staffing.issue_ending_notices` — the IssueEndingNoticesWorkflow (14 §4.10, §7, `35` R-134) as a flow. 14 §7 says
 * the shape outright: "One step per notice in its own transaction (§4.10)", and §4.10's sequence loops "workflow
 * step per notice, own transaction". This runs OUTSIDE any transaction and opens a short one per command
 * (00 §10, 26 §4.6); `staffing.RunEndingNoticeBatches`, the declaration's command, does the same work inside ONE
 * transaction, which is why the jobs door refused this job rather than run it.
 *
 * Why that matters here and not only in principle: issuing one notice recomputes wind-down through 17, records a
 * Decision Record, opens an account review through 18 for a quality ending, starts an SLA-NOTICE clock in 26 and
 * appends an event. Holding all of that open for every notice of every batch means one practitioner's failure
 * rolls back the notices already issued to everyone before them — and an ending notice is a C2 promise
 * ("notice, reasons, human review, full pay before removal"): a notice reported as issued and then rolled back is
 * the one failure this module may not have.
 *
 * The pass, per batch:
 *   0. ListEndingNoticeWork    the batches owing a pass and their pending notices    (read transaction)
 *   1. BeginEndingNoticeBatch  → `issuing`, so an interrupted pass is resumable      (one transaction)
 *   2. IssueEndingNotice       once per notice: wind-down, DR, review, clock, event  (one transaction EACH)
 *   3. BlockEndingNotice       for a notice that refused, with its code (§4.10 item 3)
 *   4. SettleEndingNoticeBatch → `issued` | `partially_blocked`                      (one transaction)
 *
 * Failure isolation, in the order the pass meets it:
 *   - a refused notice is recorded `blocked` and the pass moves to the next practitioner. This is the designed
 *     fail-closed outcome (X8, AP11), not a job failure: A-10 lists the notice with retry, and failing the run on
 *     it would alarm every ten minutes for as long as a human takes to act.
 *   - a refused batch step (begin, settle) or a notice that cannot even be recorded as blocked leaves the rest of
 *     the pass running and sets `errorCode`. The jobs route reads `errorCode` off a plain summary and fails the run
 *     (`apps/web/app/api/jobs/[...job]/route.ts`, the `path === 'workflow'` branch), so the operator sees a cause
 *     AND the full account of what the pass did — which returning a failed `Result` would throw away.
 */
import { systemActor, type ActorContext } from '@pantheons/kernel';
import { BeginEndingNoticeBatch, BlockEndingNotice, SettleEndingNoticeBatch } from '../commands/ending-notice-pass';
import { IssueEndingNotice } from '../commands/issue-ending-notice';
import { ISSUE_ENDING_NOTICES_JOB } from '../domain/endings';
import { ListEndingNoticeWork } from '../queries/descriptors';
import type { StaffingRuntime } from './runtime';

export interface EndingNoticeBatchOutcome {
  readonly batchId: string;
  /** The batch's status when the pass left it. */
  readonly status: string;
  readonly issued: number;
  readonly blocked: number;
  /** Notices that were no longer pending by the time their step ran (a concurrent pass, or a withdrawal). */
  readonly skipped: number;
  /** Notices that refused AND could not be recorded as blocked; they stay `pending` for the next pass. */
  readonly unrecorded: number;
  readonly errorCode: string | null;
}

export interface EndingNoticesSummary {
  readonly batches: number;
  readonly notices: number;
  readonly issued: number;
  readonly blocked: number;
  readonly skipped: number;
  readonly unrecorded: number;
  readonly outcomes: readonly EndingNoticeBatchOutcome[];
  /** The first step failure of the pass; null when every step the pass attempted was accepted. */
  readonly errorCode: string | null;
}

const empty = (errorCode: string | null): EndingNoticesSummary => ({ batches: 0, notices: 0, issued: 0, blocked: 0, skipped: 0, unrecorded: 0, outcomes: [], errorCode });

export async function runIssueEndingNotices(
  rt: StaffingRuntime,
  correlationId: string,
  actor: ActorContext = systemActor(ISSUE_ENDING_NOTICES_JOB, correlationId),
): Promise<EndingNoticesSummary> {
  const work = await rt.query(ListEndingNoticeWork, actor, {});
  // Nothing was attempted, so nothing is isolated from anything: the run fails with the reason it could not look.
  if (!work.ok) return empty(work.error.code);

  const outcomes: EndingNoticeBatchOutcome[] = [];
  let firstError: string | null = null;
  const note = (code: string): string => {
    firstError ??= code;
    return code;
  };

  for (const batch of work.value) {
    const begun = await rt.command(BeginEndingNoticeBatch, actor, { batchId: batch.batchId });
    if (!begun.ok) {
      outcomes.push({ batchId: batch.batchId, status: batch.status, issued: 0, blocked: 0, skipped: batch.noticeIds.length, unrecorded: 0, errorCode: note(begun.error.code) });
      continue;
    }
    if (begun.value.status !== 'issuing') {
      // Cancelled, or settled by the pass that overlapped this one. Not a failure, and not this pass's work.
      outcomes.push({ batchId: batch.batchId, status: begun.value.status, issued: 0, blocked: 0, skipped: batch.noticeIds.length, unrecorded: 0, errorCode: null });
      continue;
    }

    let issued = 0;
    let blocked = 0;
    let skipped = 0;
    let unrecorded = 0;
    let batchError: string | null = null;
    for (const endingNoticeId of batch.noticeIds) {
      const attempt = await rt.command(IssueEndingNotice, actor, { endingNoticeId });
      if (attempt.ok) {
        if (attempt.value.issued) issued += 1;
        else skipped += 1;
        continue;
      }
      const marked = await rt.command(BlockEndingNotice, actor, { endingNoticeId, errorCode: attempt.error.code });
      if (marked.ok) {
        if (marked.value.blocked) blocked += 1;
        else skipped += 1;
      } else {
        unrecorded += 1;
        batchError ??= note(marked.error.code);
      }
    }

    const settled = await rt.command(SettleEndingNoticeBatch, actor, { batchId: batch.batchId });
    if (!settled.ok) batchError ??= note(settled.error.code);
    outcomes.push({ batchId: batch.batchId, status: settled.ok ? settled.value.status : 'issuing', issued, blocked, skipped, unrecorded, errorCode: batchError });
  }

  return {
    batches: outcomes.length,
    notices: outcomes.reduce((n, o) => n + o.issued + o.blocked + o.skipped + o.unrecorded, 0),
    issued: outcomes.reduce((n, o) => n + o.issued, 0),
    blocked: outcomes.reduce((n, o) => n + o.blocked, 0),
    skipped: outcomes.reduce((n, o) => n + o.skipped, 0),
    unrecorded: outcomes.reduce((n, o) => n + o.unrecorded, 0),
    outcomes,
    errorCode: firstError,
  };
}
