/** staffing.AdvanceReferral (v1, 14 §3.15): status tiles follow the invitee's own events (applied, admitted, started). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { moveReferral, referralsWhere } from '../infra/referrals-repo';

const FROM = { applied: ['signed_up'], admitted: ['applied', 'signed_up'], started: ['admitted'] } as const;

export const AdvanceReferral = defineCommand({
  name: 'staffing.AdvanceReferral',
  input: z.object({ inviteePractitionerId: z.uuid(), to: z.enum(['applied', 'admitted', 'started']) }),
  output: z.object({ moved: z.boolean() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('staffing', async (w) => {
      const r = (await referralsWhere(w, { inviteePractitionerId: input.inviteePractitionerId }))[0];
      if (!r) return ok({ moved: false });
      // signed_up → admitted moves through applied (the machine has no shortcut).
      if (input.to === 'admitted' && r.status === 'signed_up') await moveReferral(w, r.id, ['signed_up'], 'applied');
      return ok({ moved: await moveReferral(w, r.id, FROM[input.to], input.to) });
    }),
});
