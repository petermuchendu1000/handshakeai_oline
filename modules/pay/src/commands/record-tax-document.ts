/**
 * pay.RecordTaxDocument (17 §5.1, v1; E-57, S-27.7): an annual tax document (1099-NEC or the annual pay summary) is
 * recorded from the file the flow rendered and uploaded. `pay.tax_document.ready`.
 */
import { PayTaxDocumentReady } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { newId, q } from '../infra/db';
import { guarded } from './_shared';

const uuid = z.uuid();
export const ISSUE_ANNUAL_TAX_JOB = 'pay.issue_annual_tax_documents';

export const RecordTaxDocument = defineCommand({
  name: 'pay.RecordTaxDocument',
  input: z.object({ practitionerId: uuid, taxYear: z.number().int().min(2026).max(2100), form: z.enum(['1099_nec', 'annual_pay_summary']), fileId: uuid, documentSha256: z.string().regex(/^[0-9a-f]{64}$/), providerRef: z.string().max(120).nullable().default(null), correctsId: uuid.nullable().default(null) }),
  output: z.object({ taxDocumentId: uuid }),
  consequential: false,
  authorize: (actor) => isSystem(actor, ISSUE_ANNUAL_TAX_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ taxDocumentId: string }>(async () => {
      const id = newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        const rows = await q(w)<{ id: string }[]>`
          insert into pay.tax_documents (id, practitioner_id, tax_year, form, provider_ref, file_id, document_sha256, issued_at, corrects_id)
          values (${id}, ${input.practitionerId}, ${input.taxYear}, ${input.form}, ${input.providerRef}, ${input.fileId}, ${input.documentSha256}, ${ctx.now}, ${input.correctsId})
          on conflict (practitioner_id, tax_year, form) where corrects_id is null do nothing returning id`;
        const docId = rows[0]?.id ?? id;
        if (rows[0]) {
          const e = await ctx.emit(PayTaxDocumentReady, { tax_document_id: formatTypedId('txd', docId), tax_year: input.taxYear, form: input.form }, { aggregateId: docId, subjectPractitionerId: input.practitionerId });
          if (!e.ok) return e;
        }
        return ok({ taxDocumentId: docId });
      });
    }),
});
