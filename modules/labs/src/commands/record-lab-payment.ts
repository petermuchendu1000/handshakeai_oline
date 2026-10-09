/**
 * `labs.RecordLabPayment` (13 §5.1.6, §4.13 item 5): from the Stripe ACL (system, idempotent on the provider payment
 * reference) or a finance preparer recording a wire. Payments never exceed the total (`LABS.OVERPAYMENT`, held for
 * finance); fully paid → `paid`, `labs.invoice.paid`. Practitioner pay never reads any of this (C5).
 */
import { LabsInvoicePaid } from '@pantheons/contracts/labs';
import { defineCommand, instantSchema, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { PAYMENT_METHODS } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { addPaid, getInvoice, insertPayment, setInvoiceStatus } from '../infra/billing-repo';
import { guarded } from '../infra/sql';
import { isStaffWith, isSystemActor, staffCan, tid } from './_shared';

export const STRIPE_ACL_CONSUMER = 'labs.on_stripe_invoice_event';

export const RecordLabPayment = defineCommand({
  name: 'labs.RecordLabPayment',
  input: z.object({
    invoiceId: z.uuid(),
    amountMinor: z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform((v) => BigInt(v)),
    currency: z.string().regex(/^[A-Z]{3}$/),
    method: z.enum(PAYMENT_METHODS),
    providerPaymentRef: z.string().min(1).max(200).nullable().default(null),
    webhookInboxId: z.uuid().nullable().default(null),
    receivedAt: instantSchema,
  }),
  output: z.object({ invoiceId: z.uuid(), recorded: z.boolean(), status: z.string() }),
  consequential: false,
  errors: labsCodes('OVERPAYMENT', 'INVOICE_NOT_PAYABLE', 'INVOICE_CURRENCY_MISMATCH'),
  authorize: (actor) => isStaffWith(actor, ['finance_preparer']) || isSystemActor(actor),
  handler: async (ctx, input) => {
    const invoice = await getInvoice(ctx.tx, input.invoiceId);
    if (!invoice) return labsFail('NOT_FOUND');
    if (ctx.actor.kind === 'staff') {
      if (!(await staffCan(ctx.tx, 'invoices:write', invoice.labOrgId))) return labsFail('FORBIDDEN');
      if (input.method !== 'bank_transfer') return labsFail('FORBIDDEN', { staff: 'bank_transfer only' });
    }
    return ctx.asWriter('labs', async (w) => {
      const paid = await guarded(w, async () => insertPayment(w, { labOrgId: invoice.labOrgId, invoiceId: invoice.id, amountMinor: input.amountMinor, currency: input.currency, method: input.method, providerPaymentRef: input.providerPaymentRef, webhookInboxId: input.webhookInboxId, receivedAt: input.receivedAt, recordedBy: ctx.actor.userId }));
      if (!paid.ok) return paid;
      if (paid.value === null) return ok({ invoiceId: invoice.id, recorded: false, status: invoice.status });
      const totals = await addPaid(w, invoice.id, input.amountMinor);
      let status: string = invoice.status;
      if (totals.amountPaidMinor === totals.totalMinor) {
        await setInvoiceStatus(w, invoice.id, ['issued', 'overdue'], 'paid');
        status = 'paid';
        const after = await getInvoice(w, invoice.id);
        const emitted = await ctx.emit(LabsInvoicePaid, { invoice_id: tid('inv', invoice.id), paid_at: after?.paidAt ?? ctx.now }, { aggregateId: invoice.id, tenantId: invoice.labOrgId });
        if (!emitted.ok) return emitted;
      }
      await ctx.recordAudit({ action: 'create', objectType: 'invoice_payment', objectId: paid.value, objectRef: invoice.invoiceNumber, labOrgId: invoice.labOrgId, clientVisibility: 'visible', details: { method: input.method } });
      return ok({ invoiceId: invoice.id, recorded: true, status });
    });
  },
});
