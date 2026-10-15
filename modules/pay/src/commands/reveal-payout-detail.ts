/**
 * pay.RevealPayoutDetail (17 §6.1; A-18): a finance_approver with `pay:reveal_pii` reveals the masked payout hint or
 * provider reference of a practitioner (never their own), for a named purpose. The reveal is audited (`reveal_pii`).
 * The W-8BEN itself is streamed by the file port, never returned here.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { anyRole } from '../domain/authz';
import { q } from '../infra/db';
import { methodById } from '../infra/payees';
import { guarded, payFail, practitionerOfUser, staffCan } from './_shared';

const uuid = z.uuid();

export const RevealPayoutDetail = defineCommand({
  name: 'pay.RevealPayoutDetail',
  input: z.object({ payoutMethodId: uuid.nullable().default(null), taxProfileId: uuid.nullable().default(null), purposeCode: z.enum(['payment', 'legal_request', 'safety', 'support_request']) }),
  output: z.object({ displayHint: z.string().nullable(), providerPayeeRef: z.string().nullable(), taxFileId: uuid.nullable() }),
  consequential: false,
  authorize: (actor) => anyRole(actor, ['finance_approver']),
  handler: (ctx, input) =>
    guarded<{ displayHint: string | null; providerPayeeRef: string | null; taxFileId: string | null }>(async () => {
      // `authorize` holds the finance_approver role, which is not the same as the grant: no policy on
      // `pay.payout_methods` or `pay.tax_profiles` tests `pay:reveal_pii` (they test `pay:read`, through
      // `app.pay_staff_full`), so without this the permission is enforced by nothing but the role mapping in
      // the IAM seed and a reveal keeps working after the permission is withdrawn from the role.
      if (!(await staffCan(ctx.tx, 'pay:reveal_pii'))) return payFail('forbidden', { reason: 'pay:reveal_pii' });
      if (input.payoutMethodId) {
        const m = await methodById(ctx.tx, input.payoutMethodId);
        if (!m) return payFail('notFound');
        if ((await practitionerOfUser(ctx.tx, ctx.actor.userId)) === m.practitionerId) return payFail('forbidden', { reason: 'own_pay' });
        await ctx.recordAudit({ action: 'reveal_pii', objectType: 'payout_method', objectId: m.id, subjectPractitionerId: m.practitionerId, purposeCode: input.purposeCode });
        return ok({ displayHint: m.displayHint, providerPayeeRef: m.providerPayeeRef, taxFileId: null });
      }
      if (input.taxProfileId) {
        const prof = (await q(ctx.tx)<{ practitioner_id: string; file_id: string | null }[]>`select practitioner_id, file_id from pay.tax_profiles where id = ${input.taxProfileId}`)[0];
        if (!prof) return payFail('notFound');
        if ((await practitionerOfUser(ctx.tx, ctx.actor.userId)) === prof.practitioner_id) return payFail('forbidden', { reason: 'own_pay' });
        await ctx.recordAudit({ action: 'reveal_pii', objectType: 'tax_profile', objectId: input.taxProfileId, subjectPractitionerId: prof.practitioner_id, purposeCode: input.purposeCode });
        return ok({ displayHint: null, providerPayeeRef: null, taxFileId: prof.file_id });
      }
      return payFail('validation', { reason: 'nothing_to_reveal' });
    }),
});
