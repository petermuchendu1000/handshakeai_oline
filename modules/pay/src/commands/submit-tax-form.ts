/**
 * pay.SubmitTaxForm (17 §4.13; C5, C15, SIGN DR): a practitioner submits a tax form. The in-app W-8BEN is a signed,
 * age-encrypted PDF (rendered, sealed and uploaded by the flow); here the finalised file id, its hash and the typed
 * signature are recorded as the tax profile with a SIGN decision record. US persons' W-9 is collected inside Stripe
 * (collectedVia stripe_connect, no in-app file). `pay.tax_form.submitted`.
 */
import { PayTaxFormSubmitted } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { w8benValidUntil } from '../domain/schedule';
import { newId } from '../infra/db';
import { currentTaxProfile, insertTaxProfile, taxProfilesOf, updateTaxProfile } from '../infra/payees';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const SubmitTaxForm = defineCommand({
  name: 'pay.SubmitTaxForm',
  input: z.object({ formType: z.enum(['w9', 'w8ben']), collectedVia: z.enum(['stripe_connect', 'in_app']), fileId: uuid.nullable().default(null), documentSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().default(null), treatyClaimed: z.boolean().default(false), signatureText: z.string().min(2).max(200).nullable().default(null) }),
  output: z.object({ taxProfileId: uuid, decisionRecordId: uuid.nullable() }),
  consequential: true,
  reasonFamily: 'SIGN',
  commitments: ['C5'],
  authorize: (actor) => isPractitioner(actor),
  handler: (ctx, input) =>
    guarded<{ taxProfileId: string; decisionRecordId: string | null }>(async () => {
      const practitionerId = ctx.actor.kind === 'practitioner' ? ctx.actor.practitionerId : undefined;
      if (!practitionerId) return payFail('forbidden');
      if (input.formType === 'w9' && input.collectedVia !== 'stripe_connect') return payFail('validation', { reason: 'w9_in_stripe_only' });
      if (input.collectedVia === 'in_app' && (input.fileId === null || input.documentSha256 === null || input.signatureText === null)) return payFail('validation', { reason: 'signed_file_required' });
      const current = currentTaxProfile(await taxProfilesOf(ctx.tx, practitionerId));
      const profileId = newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        let drId: string | null = null;
        if (input.collectedVia === 'in_app') {
          const dr = await ctx.recordDecision({ action: 'SIGN/tax_form', reasonCode: 'SIGN/tax_form_signature', reasoning: `W-8BEN signed: ${input.signatureText}`, subject: { type: 'tax_profile', id: profileId }, subjectPractitionerId: practitionerId, commitments: ['C15'], facts: { form_type: input.formType, document_sha256: input.documentSha256 } });
          if (!dr.ok) return dr;
          drId = toUuid(dr.value.decisionRecordId);
        }
        if (current) await updateTaxProfile(w, current.id, { status: 'superseded' });
        await insertTaxProfile(w, { id: profileId, practitionerId, formType: input.formType, collectedVia: input.collectedVia, status: input.collectedVia === 'stripe_connect' ? 'validating' : 'submitted', signedAt: input.collectedVia === 'in_app' ? ctx.now : null, signatureDrId: drId, fileId: input.fileId, documentSha256: input.documentSha256, treatyClaimed: input.treatyClaimed, validUntilOn: input.formType === 'w8ben' ? w8benValidUntil(ctx.now) : null, supersedesId: current?.id ?? null });
        await ctx.recordAudit({ action: 'upload', objectType: 'tax_profile', objectId: profileId, subjectPractitionerId: practitionerId, ...(drId ? { decisionRecordId: drId } : {}) });
        const e = await ctx.emit(PayTaxFormSubmitted, { tax_profile_id: formatTypedId('txp', profileId), form_type: input.formType }, { aggregateId: profileId, subjectPractitionerId: practitionerId });
        if (!e.ok) return e;
        return ok({ taxProfileId: profileId, decisionRecordId: drId });
      });
    }),
});
