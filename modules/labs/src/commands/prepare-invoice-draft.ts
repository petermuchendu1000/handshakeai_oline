/**
 * `labs.PrepareInvoiceDraft` (13 §5.1.6, §4.13 item 2): groups the tenant's unallocated usage in the period per
 * project × engagement × line type, prices it from the signed SOW's `unit_prices` (hours half-up per line, 00 §7.1),
 * keeps zero-cost rework lines visible and bands wind-down lines (D-19). No line names a practitioner (X10). The job
 * `labs.prepare_invoice_drafts` runs it for every billing account on the cadence; a finance preparer can run one.
 */
import { defineCommand, ok, type DbTransaction } from '@pantheons/kernel';
import { z } from 'zod';
import { aggregateUsage, invoiceTotals, unitPricesSchema, type UnitPrices, type UsageRow } from '../domain/billing';
import type { BillingLineType } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import {
  clearDraftLines, draftInvoiceForPeriod, getBillingAccount, insertInvoice, insertLine, linkDraftLineUsage, setDraftTotals, unallocatedUsage,
} from '../infra/billing-repo';
import { getProject } from '../infra/projects-repo';
import { signedVersionForProject } from '../infra/sow-repo';
import { sqlOf } from '../infra/sql';
import { isStaffWith, isSystemActor, staffCan } from './_shared';

export const PREPARE_INVOICE_DRAFTS_JOB = 'labs.prepare_invoice_drafts';

const LINE_LABEL: Record<BillingLineType, string> = {
  production_items: 'Accepted items', production_hours: 'Expert hours', referee_review: 'Referee review', pilot: 'Pilot', calibration: 'Calibration round',
  qualification: 'Qualification', standards_authoring: 'Standards authoring', wind_down: 'Wind-down pay (ending early clause)', rework_zero_cost: 'Rework at our cost',
  minimum_commitment_true_up: 'Minimum commitment true-up', adjustment: 'Adjustment',
};

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Builds (or rebuilds) the draft for one account and period; pricing failures are found before anything is written. */
async function prepareOne(w: DbTransaction, billingAccountId: string, periodStartOn: string, periodEndOn: string) {
  const account = await getBillingAccount(w, billingAccountId);
  if (!account) return labsFail('NOT_FOUND');
  const usage = await unallocatedUsage(w, account.labOrgId, periodStartOn, periodEndOn);
  if (usage.length === 0) return labsFail('NOTHING_TO_INVOICE');
  const sowByProject = new Map<string, { id: string; prices: UnitPrices; currency: string }>();
  for (const projectId of new Set(usage.map((u) => u.projectId))) {
    const signed = await signedVersionForProject(w, projectId);
    if (signed) sowByProject.set(projectId, { id: signed.id, prices: unitPricesSchema.catch({}).parse(signed.terms.unit_prices), currency: signed.terms.currency });
  }
  const rows: UsageRow[] = usage.filter((u) => sowByProject.has(u.projectId)).map((u) => ({ ...u, sowVersionId: (sowByProject.get(u.projectId) as { id: string }).id }));
  const currency = account.defaultCurrency;
  const { lines, failures } = aggregateUsage(rows.filter((r) => (sowByProject.get(r.projectId)?.currency ?? currency) === currency), new Map([...sowByProject.values()].map((s) => [s.id, s.prices])));
  if (failures.length > 0) return labsFail('PRICE_MISSING', { failures });
  if (lines.length === 0) return labsFail('NOTHING_TO_INVOICE');
  let invoice = await draftInvoiceForPeriod(w, account.id, periodStartOn, periodEndOn);
  let invoiceId: string;
  if (invoice) {
    await clearDraftLines(w, invoice.id);
    invoiceId = invoice.id;
  } else {
    invoiceId = await insertInvoice(w, { labOrgId: account.labOrgId, billingAccountId: account.id, kind: 'invoice', correctsInvoiceId: null, periodStartOn, periodEndOn, currency });
    invoice = null;
  }
  let order = 0;
  for (const l of lines) {
    const project = await getProject(w, l.projectId);
    const lineId = await insertLine(w, {
      labOrgId: account.labOrgId, invoiceId, projectId: l.projectId, engagementId: l.engagementId, lineType: l.lineType,
      description: `${LINE_LABEL[l.lineType]} · ${project?.name ?? 'Project'}`.slice(0, 300), quantity: l.quantity, quantityUnit: l.quantityUnit,
      unitPriceMinor: l.unitPriceMinor, amountMinor: l.amountMinor, currency, sowVersionId: l.sowVersionId, sowClauseKey: l.sowClauseKey,
      practitionerCountBand: l.practitionerCountBand, isZeroCost: l.isZeroCost, sortOrder: order++,
    });
    await linkDraftLineUsage(w, account.labOrgId, lineId, l.usageIds);
  }
  const totals = invoiceTotals(lines);
  await setDraftTotals(w, invoiceId, totals.subtotalMinor, totals.taxMinor, totals.totalMinor);
  return ok({ invoiceId, lineCount: lines.length, totalMinor: totals.totalMinor.toString() });
}

export const PrepareInvoiceDraft = defineCommand({
  name: 'labs.PrepareInvoiceDraft',
  input: z.object({ billingAccountId: z.uuid().nullable().default(null), periodStartOn: date.nullable().default(null), periodEndOn: date.nullable().default(null) }),
  output: z.object({ invoices: z.array(z.object({ billingAccountId: z.uuid(), invoiceId: z.uuid().nullable(), outcome: z.string() })) }),
  consequential: false,
  errors: labsCodes('NOTHING_TO_INVOICE', 'PRICE_MISSING'),
  authorize: (actor) => isStaffWith(actor, ['finance_preparer']) || isSystemActor(actor, PREPARE_INVOICE_DRAFTS_JOB),
  handler: async (ctx, input) => {
    // The default period is the previous calendar month in the contracting entity's zone.
    const today = new Date(Date.parse(ctx.now)).toISOString().slice(0, 10);
    const firstThis = `${today.slice(0, 7)}-01`;
    const prevEnd = new Date(Date.parse(`${firstThis}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const periodStartOn = input.periodStartOn ?? `${prevEnd.slice(0, 7)}-01`;
    const periodEndOn = input.periodEndOn ?? prevEnd;
    if (ctx.actor.kind === 'staff') {
      if (input.billingAccountId === null) return labsFail('NOT_FOUND');
      const account = await getBillingAccount(ctx.tx, input.billingAccountId);
      if (!account) return labsFail('NOT_FOUND');
      if (!(await staffCan(ctx.tx, 'invoices:write', account.labOrgId))) return labsFail('FORBIDDEN');
      return ctx.asWriter('labs', async (w) => {
        const r = await prepareOne(w, account.id, periodStartOn, periodEndOn);
        if (!r.ok) return r;
        await ctx.recordAudit({ action: 'create', objectType: 'invoice', objectId: r.value.invoiceId, labOrgId: account.labOrgId, details: { draft: true, lines: r.value.lineCount } });
        return ok({ invoices: [{ billingAccountId: account.id, invoiceId: r.value.invoiceId, outcome: 'drafted' }] });
      });
    }
    return ctx.asWriter('labs', async (w) => {
      const accounts = input.billingAccountId ? [{ id: input.billingAccountId }] : await sqlOf(w)<{ id: string }[]>`select id from labs.billing_accounts order by created_at`;
      const out: { billingAccountId: string; invoiceId: string | null; outcome: string }[] = [];
      for (const a of accounts) {
        const r = await prepareOne(w, a.id, periodStartOn, periodEndOn);
        out.push(r.ok ? { billingAccountId: a.id, invoiceId: r.value.invoiceId, outcome: 'drafted' } : { billingAccountId: a.id, invoiceId: null, outcome: r.error.code });
      }
      return ok({ invoices: out });
    });
  },
});
