/** `labs.MarkInvoiceOverdue` (13 §5.1.6; daily job `labs.mark_overdue_invoices`): `issued` past `due_on` in the contracting entity's zone → `overdue`. Never touches practitioner pay (C5, D-31). */
import { LabsInvoiceOverdue } from '@pantheons/contracts/labs';
import { civilDateIn, defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes } from '../domain/errors';
import { getInvoice, overdueCandidates, setInvoiceStatus } from '../infra/billing-repo';
import { isSystemActor, tid } from './_shared';

export const MARK_OVERDUE_INVOICES_JOB = 'labs.mark_overdue_invoices';

export const MarkInvoiceOverdue = defineCommand({
  name: 'labs.MarkInvoiceOverdue',
  input: z.object({ invoiceId: z.uuid().nullable().default(null), batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ overdue: z.number().int() }),
  consequential: false,
  errors: labsCodes(),
  authorize: (actor) => isSystemActor(actor, MARK_OVERDUE_INVOICES_JOB),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      const today = civilDateIn(ctx.now, 'Europe/London');
      const ids = input.invoiceId ? [input.invoiceId] : (await overdueCandidates(w, today, input.batchSize)).map((r) => r.id);
      let overdue = 0;
      for (const id of ids) {
        const inv = await getInvoice(w, id);
        if (!inv || inv.kind !== 'invoice' || inv.status !== 'issued' || inv.dueOn === null || inv.dueOn >= today) continue;
        if (!(await setInvoiceStatus(w, id, ['issued'], 'overdue'))) continue;
        const emitted = await ctx.emit(LabsInvoiceOverdue, { invoice_id: tid('inv', id), due_on: inv.dueOn }, { aggregateId: id, tenantId: inv.labOrgId });
        if (!emitted.ok) return emitted;
        overdue += 1;
      }
      return ok({ overdue });
    }),
});
