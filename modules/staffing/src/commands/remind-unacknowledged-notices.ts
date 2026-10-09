/**
 * staffing.RemindUnacknowledgedNotices, job `staffing.remind_unacknowledged_notices` (daily, 14 §4.10 item 9): one
 * reminder after `C2.ending_ack_reminder_days`; acknowledgement is a receipt and never gates pay. The reminder is
 * delivered by 22 from the issued notice's own type; this job only records that it is due once.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { readNumber } from '../infra/db';
import { markReminded, noticesWhere } from '../infra/endings-repo';

export const RemindUnacknowledgedNotices = defineCommand({
  name: 'staffing.RemindUnacknowledgedNotices',
  input: z.object({}),
  output: z.object({ reminded: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    const days = await readNumber(ctx, 'C2.ending_ack_reminder_days');
    if (!days.ok) return days;
    const cutoff = Date.parse(ctx.now) - days.value * 86_400_000;
    let reminded = 0;
    for (const n of await noticesWhere(ctx.tx, { statuses: ['issued'] })) {
      if (n.acknowledgedAt !== null || n.reminderSentAt !== null || n.issuedAt === null || Date.parse(n.issuedAt) > cutoff) continue;
      await ctx.asWriter('staffing', async (w) => {
        await markReminded(w, n.id, ctx.now);
        await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice', objectId: n.id, objectRef: n.ref, labOrgId: n.labOrgId, details: { reminder_due: true } });
      });
      reminded += 1;
    }
    return ok({ reminded });
  },
});
