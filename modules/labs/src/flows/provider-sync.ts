/**
 * Provider-calling job bodies (13 §7): Stripe customer and invoice sync, reconciliation and SOW PDFs. No provider
 * is called inside a transaction (00 §10): each flow reads its work with a system query, calls the port, then records
 * the provider reference with a command. Reconciliation never changes state (13 §7): mismatches are returned for the
 * finance task list.
 */
import { ok, systemActor, type Result } from '@pantheons/kernel';
import { RecordBillingCustomerRef, RecordInvoiceProviderRef } from '../commands/provider-records';
import { labsFail } from '../domain/errors';
import { ListBillingCustomersToSync, ListInvoicesToReconcile, ListInvoicesToSync } from '../queries/internal';
import type { LabsRuntime } from './runtime';

export type { LabsRuntime } from './runtime';

export async function syncBillingCustomers(rt: LabsRuntime, correlationId: string): Promise<Result<{ synced: number; failed: number }>> {
  const actor = systemActor('labs.sync_billing_customer', correlationId);
  const work = await rt.query(ListBillingCustomersToSync, actor, { limit: 20 });
  if (!work.ok) return work;
  let synced = 0;
  let failed = 0;
  for (const a of work.value) {
    const r = await rt.billing.upsertCustomer({ billingAccountId: a.billingAccountId, providerCustomerRef: a.providerCustomerRef, name: a.name, emails: a.emails, currency: a.currency });
    if (!r.ok) {
      failed += 1;
      continue;
    }
    const recorded = await rt.command(RecordBillingCustomerRef, actor, { billingAccountId: a.billingAccountId, providerCustomerRef: r.value.providerCustomerRef });
    if (recorded.ok) synced += 1;
    else failed += 1;
  }
  return ok({ synced, failed });
}

export async function syncInvoicesToProvider(rt: LabsRuntime, correlationId: string): Promise<Result<{ synced: number; failed: number }>> {
  const actor = systemActor('labs.sync_invoice_to_provider', correlationId);
  const work = await rt.query(ListInvoicesToSync, actor, { limit: 20 });
  if (!work.ok) return work;
  let synced = 0;
  let failed = 0;
  for (const i of work.value) {
    let customer = i.providerCustomerRef;
    if (!customer) {
      // Customer first (the customer sync may not have run yet).
      const c = await syncBillingCustomers(rt, correlationId);
      if (!c.ok) return c;
      const again = await rt.query(ListInvoicesToSync, actor, { limit: 20 });
      customer = again.ok ? (again.value.find((x) => x.invoiceId === i.invoiceId)?.providerCustomerRef ?? null) : null;
      if (!customer) {
        failed += 1;
        continue;
      }
    }
    const r = await rt.billing.createInvoice({ invoiceId: i.invoiceId, invoiceNumber: i.invoiceNumber, providerCustomerRef: customer, currency: i.currency, dueOn: i.dueOn, kind: i.kind, lines: i.lines.map((l) => ({ description: l.description, amountMinor: BigInt(l.amountMinor) })) });
    if (!r.ok) {
      failed += 1;
      continue;
    }
    const recorded = await rt.command(RecordInvoiceProviderRef, actor, { invoiceId: i.invoiceId, providerInvoiceRef: r.value.providerInvoiceRef, hostedInvoiceUrl: r.value.hostedInvoiceUrl });
    if (recorded.ok) synced += 1;
    else failed += 1;
  }
  return ok({ synced, failed });
}

export async function reconcileProviderInvoices(rt: LabsRuntime, correlationId: string): Promise<Result<{ checked: number; mismatches: { invoiceId: string; ours: string; theirs: string }[] }>> {
  const actor = systemActor('labs.reconcile_provider_invoices', correlationId);
  const work = await rt.query(ListInvoicesToReconcile, actor, { limit: 200 });
  if (!work.ok) return work;
  const mismatches: { invoiceId: string; ours: string; theirs: string }[] = [];
  for (const i of work.value) {
    const s = await rt.billing.invoiceState(i.providerInvoiceRef);
    if (!s.ok) {
      mismatches.push({ invoiceId: i.invoiceId, ours: i.status, theirs: 'unavailable' });
      continue;
    }
    const expected = i.status === 'paid' ? 'paid' : i.status === 'void' ? 'void' : 'open';
    if (s.value.status !== expected || s.value.amountPaidMinor.toString() !== i.amountPaidMinor) mismatches.push({ invoiceId: i.invoiceId, ours: `${i.status}:${i.amountPaidMinor}`, theirs: `${s.value.status}:${s.value.amountPaidMinor}` });
  }
  return ok({ checked: work.value.length, mismatches });
}

/** SOW PDFs need 26's PdfRenderer adapter; until it is wired this fails closed (signing still works: the hash binds to content). */
export async function renderSowPdfs(rt: LabsRuntime, _correlationId: string): Promise<Result<{ rendered: number }>> {
  // Rendering also needs 26's RegisterUpload for the stored copy; both are unwired, so the job fails closed.
  return labsFail('DEPENDENCY_UNAVAILABLE', { port: rt.pdf ? 'RegisterUpload' : 'PdfRenderer' });
}
