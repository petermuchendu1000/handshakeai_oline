/**
 * record.AssignPromotionDecider (19 §3.5, §4.8 item 3; C10): a field-qualified decider (Panel Lead in the field or a
 * qa_lead with field scope, per the version's decider rule) who is not the applicant, not linked by referral, not
 * conflicted and did not decide their last declined application; least loaded first. Starts SLA-PROMOTION
 * (`C18.promotion_decision_business_days`) on first assignment; no clock, no assignment (RECORD.SLA_CLOCK_UNAVAILABLE).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { staffCan } from '../infra/authz';
import { findApplication } from '../infra/levels';
import { assignDecider } from './_ops/applications';
import { fail, isAnySystem, isStaffWith } from './_support';

export const AssignPromotionDecider = defineCommand({
  name: 'record.AssignPromotionDecider',
  input: z.object({ applicationId: z.uuid(), deciderUserId: z.uuid().optional() }),
  output: z.object({ applicationId: z.uuid(), deciderUserId: z.uuid(), deciderKind: z.enum(['panel_lead', 'qa_lead']), decisionDueOn: z.string() }),
  consequential: false,
  errors: ['RECORD.NO_ELIGIBLE_DECIDER', 'RECORD.SLA_CLOCK_UNAVAILABLE'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['qa_lead']),
  handler: async (ctx, input) => {
    const app = await findApplication(ctx.tx, input.applicationId);
    if (!app) return fail(RECORD_ERRORS.notFound);
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'levels:decide', null, app.field_id))) return fail(RECORD_ERRORS.forbidden);
    if (app.status === 'under_review' && app.assigned_decider_user_id) {
      return ok({ applicationId: app.id, deciderUserId: app.assigned_decider_user_id, deciderKind: 'panel_lead' as const, decisionDueOn: app.decision_due_on ?? '' });
    }
    if (app.status !== 'submitted' && app.status !== 'calibration_pending') return fail(RECORD_ERRORS.applicationAlreadyDecided);
    const target = await ctx.getParameter<number>('C18.promotion_decision_business_days', ctx.now);
    if (!target.ok) return target;
    const assigned = await assignDecider(ctx, app, {
      ...(input.deciderUserId ? { deciderUserId: input.deciderUserId } : {}),
      targetDays: Number(target.value.value),
      parameterVersionRef: `C18.promotion_decision_business_days@v${target.value.versionNo}`,
    });
    if (!assigned.ok) return assigned;
    return ok({ applicationId: app.id, deciderUserId: assigned.value.deciderUserId, deciderKind: assigned.value.kind, decisionDueOn: assigned.value.decisionDueOn });
  },
});
