/**
 * Recording provider results after a flow's out-of-transaction call (00 §10, 37 §8): the Stripe customer and
 * invoice references (13 §7 `labs.sync_billing_customer`, `labs.sync_invoice_to_provider`) and the rendered SOW PDF
 * (`labs.render_sow_pdf`). System actors only; idempotent (each column is set once). [decided in build] these
 * internal commands are not in 13 §5.1; they are the transaction half of the provider jobs (reported).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getBillingAccount, getInvoice, setProviderCustomer, setProviderInvoice } from '../infra/billing-repo';
import { getSowVersion, setVersionPdf } from '../infra/sow-repo';
import { isSystemActor } from './_shared';

export const RecordBillingCustomerRef = defineCommand({
  name: 'labs.RecordBillingCustomerRef',
  input: z.object({ billingAccountId: z.uuid(), providerCustomerRef: z.string().min(1).max(200) }),
  output: z.object({ billingAccountId: z.uuid() }),
  consequential: false,
  errors: labsCodes(),
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      const a = await getBillingAccount(w, input.billingAccountId);
      if (!a) return labsFail('NOT_FOUND');
      await setProviderCustomer(w, a.id, input.providerCustomerRef);
      return ok({ billingAccountId: a.id });
    }),
});

export const RecordInvoiceProviderRef = defineCommand({
  name: 'labs.RecordInvoiceProviderRef',
  input: z.object({ invoiceId: z.uuid(), providerInvoiceRef: z.string().min(1).max(200), hostedInvoiceUrl: z.string().regex(/^https:\/\//).max(2000).nullable() }),
  output: z.object({ invoiceId: z.uuid() }),
  consequential: false,
  errors: labsCodes(),
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      const inv = await getInvoice(w, input.invoiceId);
      if (!inv) return labsFail('NOT_FOUND');
      await setProviderInvoice(w, inv.id, input.providerInvoiceRef, input.hostedInvoiceUrl);
      return ok({ invoiceId: inv.id });
    }),
});

export const RecordSowPdf = defineCommand({
  name: 'labs.RecordSowPdf',
  input: z.object({ sowVersionId: z.uuid(), pdfFileId: z.uuid(), pdfSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ sowVersionId: z.uuid(), recorded: z.boolean() }),
  consequential: false,
  errors: labsCodes(),
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      const v = await getSowVersion(w, input.sowVersionId);
      if (!v) return labsFail('NOT_FOUND');
      return ok({ sowVersionId: v.id, recorded: await setVersionPdf(w, v.id, input.pdfFileId, input.pdfSha256) });
    }),
});
