/**
 * pay.ApplyTaxFormStatus (17 §4.13; ACL from Stripe tax status / in-app validation / the expiry job): transitions a
 * tax profile and emits `pay.tax_form.status_changed` for 22's expiry notices.
 */
import { PayTaxFormStatusChanged } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q } from '../infra/db';
import { updateTaxProfile } from '../infra/payees';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
export const TAX_EXPIRY_JOB = 'pay.check_tax_form_expiry';

export const ApplyTaxFormStatus = defineCommand({
  name: 'pay.ApplyTaxFormStatus',
  input: z.object({ taxProfileId: uuid, status: z.enum(['validating', 'valid', 'invalid', 'expiring', 'expired']), invalidReasonCode: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/).nullable().default(null) }),
  output: z.object({ taxProfileId: uuid, status: z.string() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, TAX_EXPIRY_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ taxProfileId: string; status: string }>(async () => {
      const rows = await q(ctx.tx)<{ practitioner_id: string; status: string; valid_until_on: Date | null }[]>`select practitioner_id, status, valid_until_on from pay.tax_profiles where id = ${input.taxProfileId}`;
      const tp = rows[0];
      if (!tp) return payFail('notFound');
      return ctx.asWriter('pay', async (w) => {
        await updateTaxProfile(w, input.taxProfileId, { status: input.status, invalid_reason_code: input.status === 'invalid' ? (input.invalidReasonCode ?? 'details_required') : null });
        await ctx.recordAudit({ action: 'edit', objectType: 'tax_profile', objectId: input.taxProfileId, subjectPractitionerId: tp.practitioner_id });
        const e = await ctx.emit(PayTaxFormStatusChanged, { tax_profile_id: formatTypedId('txp', input.taxProfileId), status: input.status, ...(tp.valid_until_on ? { valid_until_on: tp.valid_until_on.toISOString().slice(0, 10) } : {}) }, { aggregateId: input.taxProfileId, subjectPractitionerId: tp.practitioner_id });
        if (!e.ok) return e;
        return ok({ taxProfileId: input.taxProfileId, status: input.status });
      });
    }),
});
