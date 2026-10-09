/**
 * staffing.RunEndingNoticeBatches, job `staffing.issue_ending_notices` (IssueEndingNoticesWorkflow, R-134): every
 * approved, issuing or partially blocked batch gets a pass; blocked notices stay listed on A-10 until retried.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { batchesInStatus } from '../infra/endings-repo';
import { runBatch } from './_endings';

export const RunEndingNoticeBatches = defineCommand({
  name: 'staffing.RunEndingNoticeBatches',
  input: z.object({}),
  output: z.object({ batches: z.number().int(), issued: z.number().int(), blocked: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    let issued = 0;
    let blocked = 0;
    const batches = await batchesInStatus(ctx.tx, ['approved', 'issuing']);
    for (const b of batches) {
      const r = await runBatch(ctx, b.id);
      if (!r.ok) return r;
      issued += r.value.issued;
      blocked += r.value.blocked;
    }
    return ok({ batches: batches.length, issued, blocked });
  },
});
