/**
 * Module-internal queries the provider flows call (not part of 13 §5.2's contract; descriptors stay in this module).
 * System actors only. Lines carry descriptions and amounts only (no practitioner data, X10).
 */
import { defineQuery, ok, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import { getBillingAccount, getInvoice, issuedWithoutProvider, listLines } from '../infra/billing-repo';
import { sqlOf } from '../infra/sql';
import { isSystemActor } from '../commands/_shared';

const uuid = z.uuid();
const minor = z.string().regex(/^-?\d+$/);

export const ListInvoicesToSync = queryDescriptor({
  name: 'labs.ListInvoicesToSync',
  input: z.object({ limit: z.number().int().min(1).max(100).default(20) }),
  output: z.array(z.object({ invoiceId: uuid, invoiceNumber: z.string(), kind: z.enum(['invoice', 'credit_note']), currency: z.string(), dueOn: z.string(), billingAccountId: uuid, providerCustomerRef: z.string().nullable(), lines: z.array(z.object({ description: z.string(), amountMinor: minor })) })),
});

export const listInvoicesToSync = defineQuery(ListInvoicesToSync, {
  authorize: (a) => isSystemActor(a),
  handler: async (ctx, input) => {
    const out = [];
    for (const { id } of await issuedWithoutProvider(ctx.tx, input.limit)) {
      const i = await getInvoice(ctx.tx, id);
      if (!i || i.invoiceNumber === null || i.dueOn === null) continue;
      const account = await getBillingAccount(ctx.tx, i.billingAccountId);
      out.push({
        invoiceId: i.id, invoiceNumber: i.invoiceNumber, kind: i.kind, currency: i.currency, dueOn: i.dueOn, billingAccountId: i.billingAccountId, providerCustomerRef: account?.providerCustomerRef ?? null,
        lines: (await listLines(ctx.tx, i.id)).filter((l) => !l.isZeroCost).map((l) => ({ description: l.description, amountMinor: l.amountMinor.toString() })),
      });
    }
    return ok(out);
  },
});

export const ListBillingCustomersToSync = queryDescriptor({
  name: 'labs.ListBillingCustomersToSync',
  input: z.object({ limit: z.number().int().min(1).max(100).default(20) }),
  output: z.array(z.object({ billingAccountId: uuid, name: z.string(), emails: z.array(z.string()), currency: z.string(), providerCustomerRef: z.string().nullable() })),
});

export const listBillingCustomersToSync = defineQuery(ListBillingCustomersToSync, {
  authorize: (a) => isSystemActor(a),
  handler: async (ctx, input) => {
    // [decided in build: accounts without a provider customer; edits to an existing customer are pushed when the
    // next invoice syncs, so a lock_version-keyed outbox consumer is not needed for MVP.]
    const rows = await sqlOf(ctx.tx)<{ id: string; billing_entity_name: string; billing_contact_emails: string[]; default_currency: string; provider_customer_ref: string | null }[]>`
      select id, billing_entity_name, billing_contact_emails, default_currency, provider_customer_ref from labs.billing_accounts
       where provider_customer_ref is null order by created_at limit ${input.limit}`;
    return ok(rows.map((r) => ({ billingAccountId: r.id, name: r.billing_entity_name, emails: r.billing_contact_emails, currency: r.default_currency, providerCustomerRef: r.provider_customer_ref })));
  },
});

export const ListInvoicesToReconcile = queryDescriptor({
  name: 'labs.ListInvoicesToReconcile',
  input: z.object({ limit: z.number().int().min(1).max(500).default(200) }),
  output: z.array(z.object({ invoiceId: uuid, providerInvoiceRef: z.string(), status: z.string(), totalMinor: minor, amountPaidMinor: minor })),
});

export const listInvoicesToReconcile = defineQuery(ListInvoicesToReconcile, {
  authorize: (a) => isSystemActor(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ id: string; provider_invoice_ref: string; status: string; total_minor: string; amount_paid_minor: string }[]>`
      select id, provider_invoice_ref, status, total_minor::text, amount_paid_minor::text from labs.invoices
       where provider_invoice_ref is not null and status in ('issued','overdue','paid','void') order by issued_at desc limit ${input.limit}`;
    return ok(rows.map((r) => ({ invoiceId: r.id, providerInvoiceRef: r.provider_invoice_ref, status: r.status, totalMinor: r.total_minor, amountPaidMinor: r.amount_paid_minor })));
  },
});

export const internalQueries = [listInvoicesToSync, listBillingCustomersToSync, listInvoicesToReconcile] as const;
