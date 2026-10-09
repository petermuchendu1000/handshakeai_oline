/**
 * staffing.AttributeReferral (v1, 14 §3.15; M-18; `iam.user.created` with `ref` attribution). First touch within
 * `staffing.referral_attribution_days`; never the referrer themself. Referrals never influence vetting, matching or
 * Standing (I-18).
 */
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingReferralAttributed } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { attributionAllowed } from '../domain/referrals';
import { readNumber } from '../infra/db';
import { findCodeByCode, findInvited, insertReferral, moveReferral, referralsWhere } from '../infra/referrals-repo';

export const AttributeReferral = defineCommand({
  name: 'staffing.AttributeReferral',
  input: z.object({ practitionerId: z.uuid(), code: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{10}$/), emailHmac: z.string().regex(/^[0-9a-f]{64}$/).nullable().default(null), firstSeenAt: z.string() }),
  output: z.object({ referralId: z.uuid().nullable() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const days = await readNumber(ctx, 'staffing.referral_attribution_days');
    if (!days.ok) return days;
    return ctx.asWriter('staffing', async (w) => {
      const code = await findCodeByCode(w, input.code);
      if (!code) return ok({ referralId: null });
      const already = (await referralsWhere(w, { inviteePractitionerId: input.practitionerId })).length > 0;
      if (!attributionAllowed({ invitedAt: input.firstSeenAt, now: ctx.now, windowDays: days.value, referrerPractitionerId: code.referrerPractitionerId, inviteePractitionerId: input.practitionerId, alreadyAttributed: already })) return ok({ referralId: null });
      const id = (await findInvited(w, code.id, input.emailHmac)) ?? (await insertReferral(w, { codeId: code.id, inviteeEmail: null, inviteeEmailHmac: input.emailHmac }));
      if (!(await moveReferral(w, id, ['invited'], 'signed_up', { inviteePractitionerId: input.practitionerId, at: ctx.now }))) return ok({ referralId: null });
      const e = await ctx.emit(StaffingReferralAttributed, { referral_id: formatTypedId('rfr', id), referral_code_id: formatTypedId('rfc', code.id) }, { aggregateId: id, subjectPractitionerId: code.referrerPractitionerId });
      return e.ok ? ok({ referralId: id }) : e;
    });
  },
});
