/**
 * staffing.ListEndingNoticeWork (14 §4.10, §7): step 0 of the IssueEndingNoticesWorkflow — what the pass has to do,
 * read in its own read-only transaction so the per-notice steps that follow each get a short one of their own
 * (00 §10, 26 §4.6). System-only, and only this job's system actor: no page reads it.
 */
import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import { ISSUE_ENDING_NOTICES_JOB, PASSABLE_BATCH_STATUSES } from '../domain/endings';
import { batchesInStatus, noticesWhere } from '../infra/endings-repo';
import { ListEndingNoticeWork } from './descriptors';

type Row = { batchId: string; labOrgId: string; status: 'approved' | 'issuing' | 'partially_blocked'; noticeIds: string[] };

export const listEndingNoticeWork = defineQuery(ListEndingNoticeWork, {
  authorize: (actor) => isSystem(actor, ISSUE_ENDING_NOTICES_JOB),
  handler: async (ctx, input) => {
    const out: Row[] = [];
    for (const batch of await batchesInStatus(ctx.tx, PASSABLE_BATCH_STATUSES)) {
      const pending = await noticesWhere(ctx.tx, { batchId: batch.id, statuses: ['pending'] });
      /*
       * `approved` and `issuing` are always returned: an approved batch has a pass owing, and an `issuing` one is
       * where a pass stopped mid-batch, so it needs settling even with nothing pending left. A `partially_blocked`
       * batch with nothing pending is already settled — returning it would move it to `issuing` and straight back
       * every ten minutes, writing a status round trip that says nothing happened.
       */
      if (pending.length === 0 && batch.status === 'partially_blocked') continue;
      out.push({ batchId: batch.id, labOrgId: batch.labOrgId, status: batch.status as Row['status'], noticeIds: pending.map((n) => n.id) });
      if (out.length >= input.maxBatches) break;
    }
    return ok(out);
  },
});
