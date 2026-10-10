/**
 * W-8BEN submission flow (17 §4.13; C5, C15, R-078): render the form in our tokens, seal it to the files age
 * recipient, upload it to the `tax-forms` bucket, then record the tax profile with SubmitTaxForm. The PDF is the only
 * copy of its contents — no column holds the TIN or address.
 */
import type { ActorContext, Result } from '@pantheons/kernel';
import { SubmitTaxForm } from '../commands/submit-tax-form';
import { renderTextPdf, validateW8ben, w8benBlocks, type W8benInput } from '../domain/documents';
import type { PayRuntime } from './runtime';

export async function submitTaxFormFlow(rt: PayRuntime, actor: ActorContext, input: { practitionerId: string; w8ben: W8benInput; practitionerRef: string }): Promise<Result<{ taxProfileId: string }>> {
  const errors = validateW8ben(input.w8ben);
  if (errors.length > 0) return { ok: false, error: { code: 'PAY.VALIDATION', category: 'validation', refCode: 'PAY.VALIDATION', details: { fields: errors.join(',') } } } as Result<{ taxProfileId: string }>;
  const pdf = renderTextPdf('W-8BEN', w8benBlocks(input.w8ben, { practitionerRef: input.practitionerRef, documentVersion: 'w8ben_v1' }));
  const sealed = await rt.sealer.seal(pdf);
  const uploaded = await rt.uploadSealed({ bucket: 'tax-forms', ownerType: 'tax_profile', ownerId: input.practitionerId, practitionerId: input.practitionerId, body: sealed, contentType: 'application/age', mimeType: 'application/octet-stream', extension: 'age' });
  const r = await rt.command(SubmitTaxForm, actor, { formType: 'w8ben', collectedVia: 'in_app', fileId: uploaded.fileId, documentSha256: uploaded.sha256, treatyClaimed: input.w8ben.treatyClaimed, signatureText: input.w8ben.signature });
  return r.ok ? { ok: true, value: { taxProfileId: r.value.taxProfileId } } : r;
}
