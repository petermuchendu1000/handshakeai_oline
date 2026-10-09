/**
 * `labs.VoidInvoice` (13 §5.1.6, §3.16): a finance approver voids an invoice with no payments. Usage on an issued
 * invoice is released by `release` allocations so a later invoice can bill it (L18; [decided in build] the release
 * allocations reference the voided invoice's own lines, since a void needs no credit note when nothing was paid).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { billAllocationsOfInvoice, getInvoice, insertAllocation, listPayments, setInvoiceStatus } from '../infra/billing-repo';
import { guarded } from '../infra/sql';
import { isStaffWith, staffCan } from './_shared';

export const VoidInvoice = defineCommand({
  name: 'labs.VoidInvoice',
  input: z.object({ invoiceId: z.uuid(), voidReason: z.string().trim().min(5).max(1000) }),
  output: z.object({ invoiceId: z.uuid(), releasedUsage: z.number().int() }),
  consequential: false,
  errors: labsCodes('INVOICE_HAS_PAYMENTS', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['finance_approver']),
  handler: async (ctx, input) => {
    const invoice = await getInvoice(ctx.tx, input.invoiceId);
    if (!invoice) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'invoices:approve', invoice.labOrgId))) return labsFail('FORBIDDEN');
    if ((await listPayments(ctx.tx, invoice.id)).length > 0 || invoice.amountPaidMinor > 0n) return labsFail('INVOICE_HAS_PAYMENTS');
    return ctx.asWriter('labs', async (w) => {
      const voided = await guarded(w, async () => setInvoiceStatus(w, invoice.id, ['draft', 'issued', 'overdue'], 'void', input.voidReason));
      if (!voided.ok) return voided;
      if (!voided.value) return labsFail('INVALID_TRANSITION', { status: invoice.status });
      let released = 0;
      for (const a of await billAllocationsOfInvoice(w, invoice.id)) {
        await insertAllocation(w, invoice.labOrgId, a.usageRecordId, a.invoiceLineId, 'release', a.id);
        released += 1;
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'invoice', objectId: invoice.id, objectRef: invoice.invoiceNumber, labOrgId: invoice.labOrgId, clientVisibility: 'visible', details: { status: 'void' } });
      return ok({ invoiceId: invoice.id, releasedUsage: released });
    });
  },
});
