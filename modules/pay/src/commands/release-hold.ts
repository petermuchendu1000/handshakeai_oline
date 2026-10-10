/**
 * pay.ReleaseHold (17 §3.3, §4.8, §5.1; C5, X4): finance, or the system when the basis closes without a fraud
 * finding, an unnotified hold passes `C5.hold_max_unnotified_hours`, or the review clock breaches unrenewed (R-095,
 * R-106). Lines go back to accepted (or submitted), DR `PAY-HOLD/release`, `pay.hold.released`; a release after the
 * date the lines would have been paid opens a late incident.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { canReleaseHolds } from '../domain/authz';
import { getHold, releaseHoldLines } from './_holds';
import { guarded, payFail, practitionerOfUser } from './_shared';

export const ReleaseHold = defineCommand({
  name: 'pay.ReleaseHold',
  input: z.object({
    holdId: z.uuid(),
    lineIds: z.array(z.uuid()).max(500).nullable().default(null),
    cause: z.enum(['staff_release', 'basis_closed', 'unnotified', 'review_sla_breached']).default('staff_release'),
    reasoning: z.string().min(10).max(4000).default('Released: the hold no longer has an open basis (C5, X4).'),
  }),
  output: z.object({ released: z.number().int().nonnegative(), resolved: z.boolean(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'PAY-HOLD',
  commitments: ['C5'],
  authorize: (actor) => canReleaseHolds(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      if (ctx.actor.kind === 'staff' && input.cause !== 'staff_release') return payFail('validation', { reason: 'staff_cause' });
      const hold = await getHold(ctx.tx, input.holdId);
      if (!hold) return payFail('notFound');
      if (ctx.actor.kind === 'staff' && (await practitionerOfUser(ctx.tx, ctx.actor.userId)) === hold.practitionerId) return payFail('forbidden', { reason: 'own_pay' });
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({ action: 'PAY-HOLD/release', reasonCode: `PAY-HOLD/${input.cause}`, reasoning: input.reasoning, subject: { type: 'pay_hold', id: hold.id }, subjectPractitionerId: hold.practitionerId, commitments: ['C5'] });
        if (!dr.ok) return dr;
        const r = await releaseHoldLines(ctx, w, hold, input.lineIds, toUuid(dr.value.decisionRecordId));
        if (!r.ok) return r;
        return ok({ ...r.value, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
