/**
 * record.ReassignPromotionDecider (19 §3.5 under_review → under_review): the decider became conflicted, lost access or
 * a qa_lead reassigns; never back to the same person; the clock continues.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { staffCan } from '../infra/authz';
import { findApplication } from '../infra/levels';
import { assignDecider } from './_ops/applications';
import { fail, isAnySystem, isStaffWith } from './_support';

export const ReassignPromotionDecider = defineCommand({
  name: 'record.ReassignPromotionDecider',
  input: z.object({ applicationId: z.uuid(), deciderUserId: z.uuid().optional() }),
  output: z.object({ applicationId: z.uuid(), deciderUserId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.NO_ELIGIBLE_DECIDER'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['qa_lead']),
  handler: async (ctx, input) => {
    const app = await findApplication(ctx.tx, input.applicationId);
    if (!app) return fail(RECORD_ERRORS.notFound);
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'levels:decide', null, app.field_id))) return fail(RECORD_ERRORS.forbidden);
    if (app.status !== 'under_review') return fail(RECORD_ERRORS.conflict);
    const assigned = await assignDecider(ctx, app, {
      ...(input.deciderUserId ? { deciderUserId: input.deciderUserId } : {}),
      exclude: app.assigned_decider_user_id ? [app.assigned_decider_user_id] : [],
      targetDays: 0,
      parameterVersionRef: 'continuing',
    });
    if (!assigned.ok) return assigned;
    return ok({ applicationId: app.id, deciderUserId: assigned.value.deciderUserId });
  },
});
