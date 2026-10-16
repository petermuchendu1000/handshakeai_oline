/**
 * Staffing-internal query descriptors (not part of the public contract): read only by Staffing's own flows.
 * Public descriptors live in @pantheons/contracts/staffing. Implements the work listing the
 * IssueEndingNoticesWorkflow needs (14 §4.10, §7 `staffing.issue_ending_notices`, `35` R-134).
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

/**
 * The batches the issuing pass still owes work, with the pending notices of each. One row per batch, in the order
 * the batches were prepared, so the oldest ending notice — the one whose notice period is running out first — is
 * attempted first (C2).
 */
export const ListEndingNoticeWork = queryDescriptor({
  name: 'staffing.ListEndingNoticeWork',
  input: z.object({ maxBatches: z.number().int().min(1).max(100).default(25) }),
  output: z.array(
    z.object({
      batchId: z.uuid(),
      labOrgId: z.uuid(),
      status: z.enum(['approved', 'issuing', 'partially_blocked']),
      /** Notices still `pending`; empty for an `issuing` batch a crashed pass left behind, which only needs settling. */
      noticeIds: z.array(z.uuid()),
    }),
  ),
});
