/**
 * `labs.IssueInvoice` (13 §5.1.6, §3.16, §4.13 item 3): lines non-empty, totals consistent, billing account complete;
 * the trigger assigns the gapless `INV-YYYY-NNNNNN` per contracting entity under a row lock; `due_on`; one `bill`
 * allocation per usage record (billed at most once, L18); `labs.invoice.issued` (Stripe sync, PDF, 22).
 */
import { LabsInvoiceIssued } from '@pantheons/contracts/labs';
import { civilDateIn, defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { billingAccountProblems, dueOn, invoiceTotals } from '../domain/billing';
import { labsCodes, labsFail } from '../domain/errors';
import { draftLineUsage, getBillingAccount, getInvoice, insertAllocation, issueInvoice, listLines } from '../infra/billing-repo';
import { guarded } from '../infra/sql';
import { isStaffWith, moneyJson, staffCan, tid, userOf } from './_shared';

export const IssueInvoice = defineCommand({
  name: 'labs.IssueInvoice',
  input: z.object({ invoiceId: z.uuid() }),
  output: z.object({ invoiceId: z.uuid(), invoiceNumber: z.string(), dueOn: z.string() }),
  consequential: false,
  errors: labsCodes('BILLING_ACCOUNT_INCOMPLETE', 'INVOICE_TOTALS_INCONSISTENT', 'NOTHING_TO_INVOICE', 'INVALID_TRANSITION', 'USAGE_ALREADY_BILLED'),
  authorize: (actor) => isStaffWith(actor, ['finance_preparer']),
  handler: async (ctx, input) => {
    const invoice = await getInvoice(ctx.tx, input.invoiceId);
    if (!invoice) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'invoices:write', invoice.labOrgId))) return labsFail('FORBIDDEN');
    if (invoice.status !== 'draft') return labsFail('INVALID_TRANSITION', { status: invoice.status });
    const account = await getBillingAccount(ctx.tx, invoice.billingAccountId);
    if (!account) return labsFail('NOT_FOUND');
    const missing = billingAccountProblems(account);
    if (missing.length > 0) return labsFail('BILLING_ACCOUNT_INCOMPLETE', { missing });
    const lines = await listLines(ctx.tx, invoice.id);
    if (lines.length === 0) return labsFail('NOTHING_TO_INVOICE');
    const totals = invoiceTotals(lines, invoice.taxMinor);
    if (totals.subtotalMinor !== invoice.subtotalMinor || totals.totalMinor !== invoice.totalMinor) return labsFail('INVOICE_TOTALS_INCONSISTENT');
    const due = dueOn(civilDateIn(ctx.now, 'Europe/London'), account.paymentTermsDays);
    return ctx.asWriter('labs', async (w) => {
      const issued = await guarded(w, async () => issueInvoice(w, invoice.id, userOf(ctx.actor), due));
      if (!issued.ok) return issued;
      if (!issued.value) return labsFail('INVALID_TRANSITION');
      for (const link of await draftLineUsage(w, invoice.id)) {
        const a = await guarded(w, async () => insertAllocation(w, invoice.labOrgId, link.usageRecordId, link.invoiceLineId, 'bill', null));
        if (!a.ok) return a;
      }
      const after = await getInvoice(w, invoice.id);
      const number = after?.invoiceNumber ?? '';
      const emitted = await ctx.emit(LabsInvoiceIssued, { invoice_id: tid('inv', invoice.id), kind: invoice.kind, total: moneyJson(invoice.totalMinor, invoice.currency), due_on: due }, { aggregateId: invoice.id, tenantId: invoice.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'publish', objectType: 'invoice', objectId: invoice.id, objectRef: number, labOrgId: invoice.labOrgId, clientVisibility: 'visible', details: { kind: invoice.kind } });
      return ok({ invoiceId: invoice.id, invoiceNumber: number, dueOn: due });
    });
  },
});
