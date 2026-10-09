/**
 * `labs.IssueCreditNote` (13 §5.1.6, §4.13 item 7): a finance approver issues a credit note a finance preparer drafted
 * (two people). The note's lines are positive amounts on a `credit_note` (the kind carries the sign); a line that
 * credits a corrected line in full releases that line's usage for re-billing. Issued invoices never change.
 */
import { LabsInvoiceIssued } from '@pantheons/contracts/labs';
import { civilDateIn, defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { dueOn } from '../domain/billing';
import { labsCodes, labsFail } from '../domain/errors';
import { billAllocationsOfInvoice, getBillingAccount, getInvoice, insertAllocation, insertInvoice, insertLine, issueInvoice, listLines, setDraftTotals } from '../infra/billing-repo';
import { guarded } from '../infra/sql';
import { isStaffWith, moneyJson, staffCan, tid, userOf } from './_shared';

export const IssueCreditNote = defineCommand({
  name: 'labs.IssueCreditNote',
  input: z.object({
    correctsInvoiceId: z.uuid(),
    preparedByUserId: z.uuid(),
    lines: z.array(z.object({ invoiceLineId: z.uuid(), amountMinor: z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform((v) => BigInt(v)), description: z.string().trim().min(1).max(300) })).min(1).max(100),
    reasoning: z.string().trim().min(10).max(4000),
  }),
  output: z.object({ creditNoteId: z.uuid(), invoiceNumber: z.string(), releasedUsage: z.number().int() }),
  consequential: false,
  errors: labsCodes('SAME_PERSON_APPROVAL', 'INVALID_TRANSITION', 'INVOICE_TOTALS_INCONSISTENT'),
  authorize: (actor) => isStaffWith(actor, ['finance_approver']),
  handler: async (ctx, input) => {
    const corrected = await getInvoice(ctx.tx, input.correctsInvoiceId);
    if (!corrected) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'invoices:approve', corrected.labOrgId))) return labsFail('FORBIDDEN');
    if (input.preparedByUserId === ctx.actor.userId) return labsFail('SAME_PERSON_APPROVAL');
    if (!['issued', 'overdue', 'paid'].includes(corrected.status) || corrected.kind !== 'invoice') return labsFail('INVALID_TRANSITION', { status: corrected.status });
    const originals = new Map((await listLines(ctx.tx, corrected.id)).map((l) => [l.id, l]));
    for (const l of input.lines) {
      const o = originals.get(l.invoiceLineId);
      if (!o || l.amountMinor > o.amountMinor) return labsFail('INVOICE_TOTALS_INCONSISTENT', { invoiceLineId: l.invoiceLineId });
    }
    const account = await getBillingAccount(ctx.tx, corrected.billingAccountId);
    if (!account) return labsFail('NOT_FOUND');
    return ctx.asWriter('labs', async (w) => {
      const id = await insertInvoice(w, { labOrgId: corrected.labOrgId, billingAccountId: corrected.billingAccountId, kind: 'credit_note', correctsInvoiceId: corrected.id, periodStartOn: corrected.periodStartOn, periodEndOn: corrected.periodEndOn, currency: corrected.currency });
      let order = 0;
      let total = 0n;
      const fullyCredited = new Set<string>();
      for (const l of input.lines) {
        const o = originals.get(l.invoiceLineId) as NonNullable<ReturnType<typeof originals.get>>;
        await insertLine(w, { labOrgId: corrected.labOrgId, invoiceId: id, projectId: o.projectId, engagementId: o.engagementId, lineType: 'adjustment', description: l.description, quantity: 1n, quantityUnit: 'fixed', unitPriceMinor: l.amountMinor, amountMinor: l.amountMinor, currency: corrected.currency, sowVersionId: o.sowVersionId, sowClauseKey: o.sowClauseKey, practitionerCountBand: null, isZeroCost: false, sortOrder: order++ });
        total += l.amountMinor;
        if (l.amountMinor === o.amountMinor) fullyCredited.add(o.id);
      }
      await setDraftTotals(w, id, total, 0n, total);
      const due = dueOn(civilDateIn(ctx.now, 'Europe/London'), account.paymentTermsDays);
      const issued = await guarded(w, async () => issueInvoice(w, id, userOf(ctx.actor), due));
      if (!issued.ok) return issued;
      let released = 0;
      for (const a of await billAllocationsOfInvoice(w, corrected.id)) {
        if (!fullyCredited.has(a.invoiceLineId)) continue;
        await insertAllocation(w, corrected.labOrgId, a.usageRecordId, a.invoiceLineId, 'release', a.id);
        released += 1;
      }
      const after = await getInvoice(w, id);
      const emitted = await ctx.emit(LabsInvoiceIssued, { invoice_id: tid('inv', id), kind: 'credit_note', total: moneyJson(total, corrected.currency), due_on: due }, { aggregateId: id, tenantId: corrected.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'publish', objectType: 'invoice', objectId: id, objectRef: after?.invoiceNumber ?? null, labOrgId: corrected.labOrgId, clientVisibility: 'visible', details: { kind: 'credit_note', corrects: corrected.invoiceNumber, prepared_by: input.preparedByUserId } });
      return ok({ creditNoteId: id, invoiceNumber: after?.invoiceNumber ?? '', releasedUsage: released });
    });
  },
});
