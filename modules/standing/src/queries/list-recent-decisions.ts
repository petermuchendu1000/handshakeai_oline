import { ListRecentDecisions } from '@pantheons/contracts/standing';
import { defineQuery, ok } from '@pantheons/kernel';
import { recentDecisionCounts, recentDecisions } from '../infra/decision-repo';

/** `ListRecentDecisions` (18 §5.2; 35 R-035, R-109): A-01 and A-27 read DR activity here; no texts. */
export const listRecentDecisions = defineQuery(ListRecentDecisions, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) =>
    ok({
      counts: (await recentDecisionCounts(ctx.tx, input.sinceDays)).map((c) => ({ action: c.action, producerModule: c.producer_module, count: c.count })),
      recent: (await recentDecisions(ctx.tx, input.sinceDays, input.limit)).map((r) => ({ ref: r.ref, action: r.action, producerModule: r.producer_module, commitments: r.commitments, recordedAt: r.recorded_at as never })),
    }),
});
