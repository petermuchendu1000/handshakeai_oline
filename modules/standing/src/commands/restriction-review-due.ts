/**
 * `standing.restriction_review_due` (18 §3.2, §7 daily 07:00 UTC): active restrictions whose `review_on` has come are
 * listed for the T&S and appeals leads (A-01 C4 risk for interim ones), audited here. The auto-lift at an SLA-APPEAL
 * breach (`C4.interim_breach_action = auto_lift_unless_renewed`, 35 R-106) runs on the breach event
 * (`onAppealClock`), not here.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { restrictionsReviewDue } from '../infra/case-repo';

export const RESTRICTION_REVIEW_DUE_JOB = 'standing.restriction_review_due';

export const RestrictionReviewDue = defineCommand({
  name: 'standing.RestrictionReviewDue',
  consequential: false,
  input: z.object({}),
  output: z.object({ due: z.number().int(), interim: z.number().int() }),
  authorize: (actor) => isSystem(actor, RESTRICTION_REVIEW_DUE_JOB),
  handler: async (ctx) => {
    const due = await restrictionsReviewDue(ctx.tx);
    const interim = due.filter((r) => r.kind === 'interim').length;
    if (due.length > 0) await ctx.recordAudit({ action: 'view', objectType: 'restriction', objectId: null, details: { review_due: due.length, interim_review_due: interim } });
    return ok({ due: due.length, interim });
  },
});
