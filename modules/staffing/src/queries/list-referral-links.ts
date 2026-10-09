/** staffing.ListReferralLinks (14 §5.2; 16 conflict checks, 19 decider exclusions): referrer and invitee pairs, system only. */
import { defineQuery, ok } from '@pantheons/kernel';
import { ListReferralLinks } from '@pantheons/contracts/staffing';
import { isSystemActor } from '../domain/authz';
import { sql } from '../infra/db';

export const listReferralLinks = defineQuery(ListReferralLinks, {
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const rows = await sql(ctx.tx)<{ referrer: string; invitee: string; status: string }[]>`
      select c.referrer_practitioner_id as referrer, r.invitee_practitioner_id as invitee, r.status from staffing.referrals r join staffing.referral_codes c on c.id = r.referral_code_id
       where r.invitee_practitioner_id is not null and (${input.practitionerId ?? null}::uuid is null or c.referrer_practitioner_id = ${input.practitionerId ?? null}::uuid or r.invitee_practitioner_id = ${input.practitionerId ?? null}::uuid)`;
    return ok({ pairs: rows.map((r) => ({ referrerPractitionerId: r.referrer, inviteePractitionerId: r.invitee, status: r.status })) });
  },
});
