/**
 * pay.AccrueReferralBonus (v1; 17 §5.1, D-56, D-17; on `staffing.referral.qualified`): a `referral_bonus` line, accepted.
 * The amount comes from the referral programme terms the event names; with no published amount nothing accrues and
 * the command fails closed (no invented figures).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { linesBySource } from '../infra/lines';
import { accrueSimple } from './_accrual';
import { guarded } from './_shared';

const uuid = z.uuid();

export const AccrueReferralBonus = defineCommand({
  name: 'pay.AccrueReferralBonus',
  input: z.object({ referralId: uuid, practitionerId: uuid, amountMinor: z.string().regex(/^[1-9][0-9]*$/), currency: z.string().regex(/^[A-Z]{3}$/), decisionRecordId: uuid.nullable().default(null), causeEventId: uuid.nullable().default(null) }),
  output: z.object({ lineId: uuid, created: z.boolean() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const existing = (await linesBySource(ctx.tx, 'referral', input.referralId)).find((l) => l.lineType === 'referral_bonus');
      if (existing) return ok({ lineId: existing.id, created: false });
      return ctx.asWriter('pay', async (w) => {
        const r = await accrueSimple(ctx, w, {
          practitionerId: input.practitionerId, lineType: 'referral_bonus', sourceType: 'referral', sourceId: input.referralId,
          amountMinor: BigInt(input.amountMinor), currency: input.currency, rateSource: 'fixed_amount', billableClass: 'non_billable',
          explanationCode: 'referral_bonus', decisionRecordId: input.decisionRecordId,
        }, 'accepted', input.causeEventId);
        if (!r.ok) return r;
        return ok({ lineId: r.value.id, created: r.value.created });
      });
    }),
});
