/**
 * staffing.QualifyReferral (v1, 14 §3.15, §4.12): system, when the invitee reaches
 * `staffing.referral_bonus_condition_accepted_briefs` accepted submissions (16). DR `REFERRAL/qualify`; 17 accrues
 * the bonus from `staffing.referral.qualified`.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingReferralQualified } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { readNumber } from '../infra/db';
import { callExternal, QualityCountAcceptedSubmissions } from '../infra/external';
import { moveReferral, referralsWhere } from '../infra/referrals-repo';
import { decide } from './_shared';

export const QualifyReferral = defineCommand({
  name: 'staffing.QualifyReferral',
  input: z.object({ inviteePractitionerId: z.uuid() }),
  output: z.object({ qualified: z.boolean() }),
  consequential: true,
  reasonFamily: 'REFERRAL',
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const r = (await referralsWhere(ctx.tx, { inviteePractitionerId: input.inviteePractitionerId, statuses: ['started'] }))[0];
    if (!r) return fail(STAFFING_ERRORS.invalidTransition);
    const needed = await readNumber(ctx, 'staffing.referral_bonus_condition_accepted_briefs');
    if (!needed.ok) return needed;
    const count = await callExternal(ctx, QualityCountAcceptedSubmissions, { practitionerId: input.inviteePractitionerId });
    if (!count.ok) return count;
    if (count.value.count < needed.value) return fail(STAFFING_ERRORS.invalidTransition);
    const dr = await decide(ctx, { action: 'REFERRAL/qualify', reasoning: 'The invitee met the published bonus condition.', subject: { type: 'referral', id: r.id }, subjectPractitionerId: r.referrerPractitionerId, commitments: ['C7'], proposedByRule: 'referral_bonus_condition', facts: { accepted: count.value.count, needed: needed.value } });
    if (!dr.ok) return dr;
    return ctx.asWriter('staffing', async (w) => {
      if (!(await moveReferral(w, r.id, ['started'], 'qualified', { at: ctx.now, drId: dr.value }))) return fail(STAFFING_ERRORS.invalidTransition);
      const e = await ctx.emit(StaffingReferralQualified, { referral_id: formatTypedId('rfr', r.id), referrer_practitioner_id: formatTypedId('prc', r.referrerPractitionerId), bonus_terms_version_ref: r.bonusTermsVersionRef, decision_record_id: dr.value }, { aggregateId: r.id, subjectPractitionerId: r.referrerPractitionerId, decisionRecordId: dr.value });
      return e.ok ? ok({ qualified: true }) : e;
    });
  },
});
