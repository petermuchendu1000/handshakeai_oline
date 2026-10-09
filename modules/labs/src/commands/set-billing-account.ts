/**
 * `labs.SetBillingAccount` (13 §5.1.6; L-22): the lab (finance, admin) or a finance preparer sets the billing entity,
 * address and contacts; only staff set the contracting entity and payment terms. `labs.billing_account.changed`
 * drives the Stripe customer sync (internal). [decided in build] the full tax ID is not stored until 26's envelope
 * encryption port exists (00 §14); only the last four characters are kept for display (reported).
 */
import { LabsBillingAccountChanged } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getBillingAccountForOrg, upsertBillingAccount } from '../infra/billing-repo';
import { signedVersionForProject } from '../infra/sow-repo';
import { listProjectsForOrg } from '../infra/projects-repo';
import { isLabOrStaff, nullableNumberParam, requireAccess, tid } from './_shared';

export const SetBillingAccount = defineCommand({
  name: 'labs.SetBillingAccount',
  input: z.object({
    labOrgId: z.uuid(),
    lockVersion: z.number().int().nonnegative().nullable().default(null),
    billingEntityName: z.string().trim().min(1).max(300),
    billingAddress: z.object({ line1: z.string().trim().min(1).max(200), line2: z.string().trim().max(200).optional(), city: z.string().trim().min(1).max(100), region: z.string().trim().max(100).optional(), postalCode: z.string().trim().max(20).optional(), countryCode: z.string().regex(/^[A-Z]{2}$/) }),
    taxId: z.string().trim().min(2).max(40).nullable().default(null),
    billingContactEmails: z.array(z.email()).min(1).max(10),
    defaultCurrency: z.string().regex(/^[A-Z]{3}$/),
    contractingEntityId: z.uuid().nullable().default(null),
    paymentTermsDays: z.number().int().min(1).max(180).nullable().default(null),
  }),
  output: z.object({ billingAccountId: z.uuid(), lockVersion: z.number().int() }),
  consequential: false,
  errors: labsCodes('BILLING_ACCOUNT_INCOMPLETE', 'CONFLICT'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const access = await requireAccess(ctx, { lab: 'billing:configure', staff: 'billing:configure' }, input.labOrgId);
    if (!access.ok) return access;
    const existing = await getBillingAccountForOrg(ctx.tx, input.labOrgId);
    if (access.value === 'lab' && (input.contractingEntityId !== null || input.paymentTermsDays !== null)) return labsFail('FORBIDDEN', { staffOnly: ['contractingEntityId', 'paymentTermsDays'] });
    const contractingEntityId = input.contractingEntityId ?? existing?.contractingEntityId ?? null;
    if (contractingEntityId === null) return labsFail('BILLING_ACCOUNT_INCOMPLETE', { missing: 'contracting_entity' });
    let terms = input.paymentTermsDays ?? existing?.paymentTermsDays ?? null;
    if (terms === null) {
      for (const p of await listProjectsForOrg(ctx.tx, input.labOrgId)) {
        const signed = await signedVersionForProject(ctx.tx, p.id);
        if (signed) { terms = signed.terms.payment_terms_days; break; }
      }
    }
    if (terms === null) {
      const d = await nullableNumberParam(ctx, 'labs.default_payment_terms_days');
      if (!d.ok) return labsFail('BILLING_ACCOUNT_INCOMPLETE', { missing: 'payment_terms_days' });
      terms = d.value;
    }
    if (terms === null) return labsFail('BILLING_ACCOUNT_INCOMPLETE', { missing: 'payment_terms_days' });
    const last4 = input.taxId ? input.taxId.replace(/[^0-9A-Za-z]/g, '').slice(-4) : null;
    return ctx.asWriter('labs', async (w) => {
      const saved = await upsertBillingAccount(w, {
        labOrgId: input.labOrgId, billingEntityName: input.billingEntityName, billingAddress: input.billingAddress, taxIdCiphertext: null, taxIdLast4: last4,
        contractingEntityId, defaultCurrency: input.defaultCurrency, paymentTermsDays: terms as number, billingContactEmails: input.billingContactEmails,
        expectedLockVersion: existing ? (input.lockVersion ?? existing.lockVersion) : null,
      });
      if (!saved) return labsFail('CONFLICT');
      const emitted = await ctx.emit(LabsBillingAccountChanged, { billing_account_id: tid('bac', saved.id), lock_version: saved.lockVersion }, { aggregateId: saved.id, tenantId: input.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'config_change', objectType: 'billing_account', objectId: saved.id, labOrgId: input.labOrgId, details: { tax_id: last4 === null ? 'none' : 'last4' } });
      return ok({ billingAccountId: saved.id, lockVersion: saved.lockVersion });
    });
  },
});
