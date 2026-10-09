/**
 * staffing.DisqualifyReferral (v1, 14 §3.15; E-44): a human (`supply_ops`) with a reason code; self-referral signals
 * are only signals. DR `REFERRAL/disqualify`; the reason is shown to the referrer; never affects the invitee's
 * application or anyone's Standing.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingReferralNotEligible } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { DISQUALIFY_REASON_CODES } from '../domain/referrals';
import { moveReferral, referralsWhere } from '../infra/referrals-repo';
import { staffCan } from '../infra/scope';
import { decide } from './_shared';

export const DisqualifyReferral = defineCommand({
  name: 'staffing.DisqualifyReferral',
  input: z.object({ referralId: z.uuid(), reasonCode: z.enum(DISQUALIFY_REASON_CODES), reasoning: z.string().trim().min(20).max(4000) }),
  output: z.object({ status: z.literal('not_eligible') }),
  consequential: true,
  reasonFamily: 'REFERRAL',
  authorize: staff('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'referrals:decide'))) return fail(STAFFING_ERRORS.forbidden);
    const r = (await referralsWhere(ctx.tx, { id: input.referralId }))[0];
    if (!r) return fail(STAFFING_ERRORS.notFound);
    if (!['signed_up', 'applied', 'admitted', 'started'].includes(r.status)) return fail(STAFFING_ERRORS.invalidTransition);
    const dr = await decide(ctx, { action: 'REFERRAL/disqualify', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'referral', id: r.id }, subjectPractitionerId: r.referrerPractitionerId, commitments: ['C7'] });
    if (!dr.ok) return dr;
    return ctx.asWriter('staffing', async (w) => {
      if (!(await moveReferral(w, r.id, [r.status], 'not_eligible', { reasonCode: input.reasonCode, drId: dr.value }))) return fail(STAFFING_ERRORS.invalidTransition);
      await ctx.recordAudit({ action: 'edit', objectType: 'referral', objectId: r.id, decisionRecordId: dr.value, details: { status: 'not_eligible', reason_code: input.reasonCode } });
      const e = await ctx.emit(StaffingReferralNotEligible, { referral_id: formatTypedId('rfr', r.id), reason_code: input.reasonCode, decision_record_id: dr.value }, { aggregateId: r.id, subjectPractitionerId: r.referrerPractitionerId, decisionRecordId: dr.value });
      return e.ok ? ok({ status: 'not_eligible' as const }) : e;
    });
  },
});
