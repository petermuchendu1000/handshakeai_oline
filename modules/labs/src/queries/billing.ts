/**
 * Lab billing reads (13 §5.2, §4.13; L-22, L-01 spend, A-07): invoices with lines by type (no per-person amounts or
 * names; practitioner counts as bands, X10), payments, and the spend summary (this month, committed from signed SOW
 * totals, invoiced, remaining). Lab members need `billing:read`; drafts are staff-only.
 */
import { defineQuery, ok, type QueryContext, type Result } from '@pantheons/kernel';
import { GetBillingSummary, GetInvoice, ListInvoices } from '@pantheons/contracts/labs';
import { labsFail } from '../domain/errors';
import { listProjectsForOrg } from '../infra/projects-repo';
import { committedByProject, getBillingAccount, getBillingAccountForOrg, getInvoice, listInvoicesForOrg, listLines, listPayments, spendByProjectMonth } from '../infra/billing-repo';
import { isLabOrStaff, requireAccess } from '../commands/_shared';
import { civilDateIn } from './_access';
import { invoiceRow } from './_views';

/** The tenant this read is about: the lab member's own, or the one staff name. */
async function billingTenant(ctx: QueryContext, labOrgId: string | undefined): Promise<Result<{ labOrgId: string; audience: 'lab' | 'staff' | 'system' }>> {
  const tenant = ctx.actor.kind === 'lab_member' ? (ctx.actor.labOrgId as string) : labOrgId;
  if (!tenant) return labsFail('NOT_FOUND');
  const access = await requireAccess(ctx, { lab: 'billing:read', staff: 'billing:read' }, tenant);
  if (!access.ok) return access;
  return ok({ labOrgId: tenant, audience: access.value });
}

export const listInvoicesQuery = defineQuery(ListInvoices, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const t = await billingTenant(ctx, input.labOrgId);
    if (!t.ok) return t;
    return ok({ invoices: (await listInvoicesForOrg(ctx.tx, t.value.labOrgId, t.value.audience !== 'lab')).map(invoiceRow) });
  },
});

export const getInvoiceQuery = defineQuery(GetInvoice, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const i = await getInvoice(ctx.tx, input.invoiceId);
    if (!i) return labsFail('NOT_FOUND');
    const t = await billingTenant(ctx, i.labOrgId);
    if (!t.ok) return t;
    if (t.value.labOrgId !== i.labOrgId || (t.value.audience === 'lab' && i.status === 'draft')) return labsFail('NOT_FOUND');
    const names = new Map((await listProjectsForOrg(ctx.tx, i.labOrgId)).map((p) => [p.id, p.name]));
    const account = await getBillingAccount(ctx.tx, i.billingAccountId);
    return ok({
      invoice: invoiceRow(i),
      lines: (await listLines(ctx.tx, i.id)).map((l) => ({
        lineId: l.id, projectId: l.projectId, projectName: names.get(l.projectId) ?? '', lineType: l.lineType, description: l.description, quantity: l.quantity.toString(), quantityUnit: l.quantityUnit,
        unitPriceMinor: l.unitPriceMinor.toString(), amountMinor: l.amountMinor.toString(), isZeroCost: l.isZeroCost, practitionerCountBand: l.practitionerCountBand, sowClauseKey: l.sowClauseKey,
      })),
      payments: (await listPayments(ctx.tx, i.id)).map((p) => ({ amountMinor: p.amountMinor.toString(), method: p.method, receivedAt: p.receivedAt })),
      billingEntityName: account?.billingEntityName ?? '',
    });
  },
});

export const getBillingSummary = defineQuery(GetBillingSummary, {
  authorize: (a) => isLabOrStaff(a),
  handler: async (ctx, input) => {
    const t = await billingTenant(ctx, input.labOrgId);
    if (!t.ok) return t;
    const labOrgId = t.value.labOrgId;
    const account = await getBillingAccountForOrg(ctx.tx, labOrgId);
    const projects = await listProjectsForOrg(ctx.tx, labOrgId);
    const names = new Map(projects.map((p) => [p.id, p.name]));
    const byMonth = await spendByProjectMonth(ctx.tx, labOrgId);
    const committed = await committedByProject(ctx.tx, labOrgId);
    const invoices = await listInvoicesForOrg(ctx.tx, labOrgId, false);
    const currency = account?.defaultCurrency ?? byMonth[0]?.currency ?? committed[0]?.currency ?? null;
    const month = civilDateIn(ctx.now, 'Europe/London').slice(0, 7);
    const inCurrency = <T extends { currency: string }>(rows: readonly T[]): T[] => rows.filter((r) => r.currency === currency);
    const thisMonth = inCurrency(byMonth).filter((r) => r.month === month).reduce((s, r) => s + BigInt(r.amountMinor), 0n);
    const committedTotal = inCurrency(committed).reduce((s, r) => s + BigInt(r.totalMinor ?? 0n), 0n);
    const invoiced = inCurrency(invoices).filter((i) => i.status !== 'void').reduce((s, i) => s + (i.kind === 'credit_note' ? -i.totalMinor : i.totalMinor), 0n);
    return ok({
      currency,
      thisMonthMinor: thisMonth.toString(),
      committedMinor: committedTotal.toString(),
      invoicedMinor: invoiced.toString(),
      remainingMinor: committedTotal > 0n ? (committedTotal - invoiced).toString() : null,
      overdueCount: invoices.filter((i) => i.status === 'overdue').length,
      byProjectMonth: inCurrency(byMonth).map((r) => ({ projectId: r.projectId, projectName: names.get(r.projectId) ?? '', month: r.month, amountMinor: BigInt(r.amountMinor).toString() })),
      account: account
        ? { billingAccountId: account.id, billingEntityName: account.billingEntityName, billingAddress: account.billingAddress, billingContactEmails: account.billingContactEmails, taxIdLast4: account.taxIdLast4, paymentTermsDays: account.paymentTermsDays, defaultCurrency: account.defaultCurrency, paymentMethodSummary: account.paymentMethodSummary, lockVersion: account.lockVersion }
        : null,
      projects: projects.filter((p) => p.archivedAt === null).map((p) => ({ projectId: p.id, name: p.name, poNumber: p.poNumber, lockVersion: p.lockVersion })),
    });
  },
});
