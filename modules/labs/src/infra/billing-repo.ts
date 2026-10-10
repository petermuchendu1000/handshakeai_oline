/** SQL for billing accounts, usage, invoices, lines, allocations and payments (13 §2.2, §3.16, §4.13). */
import type { DbTransaction, Instant } from '@pantheons/kernel';
import type { BillingLineType, InvoiceStatus, UsageQuantityUnit, UsageSourceType } from '../domain/enums';
import { b, iso, isoReq, sqlOf } from './sql';

export interface BillingAccountRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly billingEntityName: string;
  readonly billingAddress: Record<string, unknown>;
  readonly taxIdLast4: string | null;
  readonly contractingEntityId: string;
  readonly defaultCurrency: string;
  readonly paymentTermsDays: number;
  readonly billingContactEmails: string[];
  readonly providerCustomerRef: string | null;
  readonly paymentMethodSummary: string | null;
  readonly lockVersion: number;
}

export async function getBillingAccountForOrg(tx: DbTransaction, labOrgId: string): Promise<BillingAccountRow | null> {
  const rows = await sqlOf(tx)<{ id: string; lab_org_id: string; billing_entity_name: string; billing_address: Record<string, unknown>; tax_id_last4: string | null; contracting_entity_id: string; default_currency: string; payment_terms_days: number; billing_contact_emails: string[]; provider_customer_ref: string | null; payment_method_summary: string | null; lock_version: number }[]>`
    select id, lab_org_id, billing_entity_name, billing_address, tax_id_last4, contracting_entity_id, default_currency, payment_terms_days, billing_contact_emails,
           provider_customer_ref, payment_method_summary, lock_version from labs.billing_accounts where lab_org_id = ${labOrgId}`;
  const r = rows[0];
  return r ? { id: r.id, labOrgId: r.lab_org_id, billingEntityName: r.billing_entity_name, billingAddress: r.billing_address, taxIdLast4: r.tax_id_last4, contractingEntityId: r.contracting_entity_id, defaultCurrency: r.default_currency, paymentTermsDays: r.payment_terms_days, billingContactEmails: r.billing_contact_emails, providerCustomerRef: r.provider_customer_ref, paymentMethodSummary: r.payment_method_summary, lockVersion: r.lock_version } : null;
}

export async function getBillingAccount(tx: DbTransaction, id: string): Promise<BillingAccountRow | null> {
  const rows = await sqlOf(tx)<{ lab_org_id: string }[]>`select lab_org_id from labs.billing_accounts where id = ${id}`;
  return rows[0] ? getBillingAccountForOrg(tx, rows[0].lab_org_id) : null;
}

export async function upsertBillingAccount(
  tx: DbTransaction,
  a: { labOrgId: string; billingEntityName: string; billingAddress: Record<string, unknown>; taxIdCiphertext: Uint8Array | null; taxIdLast4: string | null; contractingEntityId: string; defaultCurrency: string; paymentTermsDays: number; billingContactEmails: readonly string[]; expectedLockVersion: number | null },
): Promise<{ id: string; lockVersion: number } | null> {
  const sql = sqlOf(tx);
  const rows = await sql<{ id: string; lock_version: number }[]>`
    insert into labs.billing_accounts (lab_org_id, billing_entity_name, billing_address, tax_id_ciphertext, tax_id_last4, contracting_entity_id, default_currency,
                                       payment_terms_days, billing_contact_emails)
    values (${a.labOrgId}, ${a.billingEntityName}, ${sql.json(a.billingAddress as never)}, ${a.taxIdCiphertext as never}, ${a.taxIdLast4}, ${a.contractingEntityId},
            ${a.defaultCurrency}, ${a.paymentTermsDays}, ${a.billingContactEmails as string[]}::text[])
    on conflict (lab_org_id) do update set
      billing_entity_name = excluded.billing_entity_name, billing_address = excluded.billing_address,
      tax_id_ciphertext = coalesce(excluded.tax_id_ciphertext, labs.billing_accounts.tax_id_ciphertext),
      tax_id_last4 = coalesce(excluded.tax_id_last4, labs.billing_accounts.tax_id_last4),
      contracting_entity_id = excluded.contracting_entity_id, default_currency = excluded.default_currency,
      payment_terms_days = excluded.payment_terms_days, billing_contact_emails = excluded.billing_contact_emails,
      lock_version = labs.billing_accounts.lock_version + 1
      where ${a.expectedLockVersion}::int is null or labs.billing_accounts.lock_version = ${a.expectedLockVersion}::int
    returning id, lock_version`;
  return rows[0] ? { id: rows[0].id, lockVersion: rows[0].lock_version } : null;
}

export async function setProviderCustomer(tx: DbTransaction, billingAccountId: string, ref: string): Promise<void> {
  await sqlOf(tx)`update labs.billing_accounts set provider_customer_ref = ${ref} where id = ${billingAccountId} and provider_customer_ref is distinct from ${ref}`;
}

// usage --------------------------------------------------------------------------------------------------------------------
export async function insertUsage(
  tx: DbTransaction,
  u: {
    labOrgId: string; projectId: string; engagementId: string | null; lineType: BillingLineType; sourceType: UsageSourceType; sourceId: string; sourceEventId: string | null;
    quantity: bigint; quantityUnit: UsageQuantityUnit; amountMinor: bigint | null; currency: string | null; occurredAt: Instant; billingPeriodOn: string; decisionRecordId: string | null; recordedBy: string | null;
  },
): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.usage_records (lab_org_id, project_id, engagement_id, line_type, source_type, source_id, source_event_id, quantity, quantity_unit, amount_minor,
                                    currency, occurred_at, billing_period_on, decision_record_id, recorded_by)
    values (${u.labOrgId}, ${u.projectId}, ${u.engagementId}, ${u.lineType}, ${u.sourceType}, ${u.sourceId}, ${u.sourceEventId}, ${b(u.quantity)}, ${u.quantityUnit},
            ${b(u.amountMinor)}, ${u.currency}, ${u.occurredAt}, ${u.billingPeriodOn}::date, ${u.decisionRecordId}, ${u.recordedBy})
    on conflict (source_type, source_id, line_type) do nothing
    returning id`;
  return rows[0]?.id ?? null;
}

/** Usage of an account's tenant not yet on an invoice (no unreleased bill allocation), in a period. */
export async function unallocatedUsage(tx: DbTransaction, labOrgId: string, periodStart: string, periodEnd: string): Promise<{ id: string; projectId: string; engagementId: string | null; lineType: BillingLineType; quantity: bigint; quantityUnit: UsageQuantityUnit; amountMinor: bigint | null; currency: string | null }[]> {
  const rows = await sqlOf(tx)<{ id: string; project_id: string; engagement_id: string | null; line_type: BillingLineType; quantity: bigint; quantity_unit: UsageQuantityUnit; amount_minor: bigint | null; currency: string | null }[]>`
    select u.id, u.project_id, u.engagement_id, u.line_type, u.quantity, u.quantity_unit, u.amount_minor, u.currency
      from labs.usage_records u
     where u.lab_org_id = ${labOrgId} and u.billing_period_on between ${periodStart}::date and ${periodEnd}::date
       and not exists (select 1 from labs.usage_allocations b where b.usage_record_id = u.id and b.allocation_kind = 'bill'
                         and not exists (select 1 from labs.usage_allocations r where r.reverses_allocation_id = b.id))
       and not exists (select 1 from labs.invoice_lines l join labs.invoices i on i.id = l.invoice_id
                        join labs.draft_line_usage dlu on dlu.invoice_line_id = l.id
                        where dlu.usage_record_id = u.id and i.status = 'draft')
     order by u.occurred_at`;
  return rows.map((r) => ({ id: r.id, projectId: r.project_id, engagementId: r.engagement_id, lineType: r.line_type, quantity: r.quantity, quantityUnit: r.quantity_unit, amountMinor: r.amount_minor, currency: r.currency }));
}

export async function usageForProject(tx: DbTransaction, projectId: string, sourceType: UsageSourceType, sourceId: string): Promise<{ id: string; quantity: bigint; lineType: string }[]> {
  return sqlOf(tx)<{ id: string; quantity: bigint; lineType: string }[]>`
    select id, quantity, line_type as "lineType" from labs.usage_records where project_id = ${projectId} and source_type = ${sourceType} and source_id = ${sourceId}`;
}

/** The usage record of a closed work session (to correct it). */
export async function usageForSource(tx: DbTransaction, sourceType: UsageSourceType, sourceId: string): Promise<{ id: string; labOrgId: string; projectId: string; engagementId: string | null; lineType: BillingLineType; quantity: bigint }[]> {
  const rows = await sqlOf(tx)<{ id: string; lab_org_id: string; project_id: string; engagement_id: string | null; line_type: BillingLineType; quantity: bigint }[]>`
    select id, lab_org_id, project_id, engagement_id, line_type, quantity from labs.usage_records where source_type = ${sourceType} and source_id = ${sourceId}`;
  return rows.map((r) => ({ id: r.id, labOrgId: r.lab_org_id, projectId: r.project_id, engagementId: r.engagement_id, lineType: r.line_type, quantity: r.quantity }));
}

// invoices -----------------------------------------------------------------------------------------------------------------
export interface InvoiceRow {
  readonly id: string;
  readonly labOrgId: string;
  readonly billingAccountId: string;
  readonly kind: 'invoice' | 'credit_note';
  readonly correctsInvoiceId: string | null;
  readonly invoiceNumber: string | null;
  readonly periodStartOn: string;
  readonly periodEndOn: string;
  readonly currency: string;
  readonly subtotalMinor: bigint;
  readonly taxMinor: bigint;
  readonly totalMinor: bigint;
  readonly amountPaidMinor: bigint;
  readonly status: InvoiceStatus;
  readonly issuedAt: Instant | null;
  readonly issuedBy: string | null;
  readonly dueOn: string | null;
  readonly paidAt: Instant | null;
  readonly voidedAt: Instant | null;
  readonly voidReason: string | null;
  readonly providerInvoiceRef: string | null;
  readonly hostedInvoiceUrl: string | null;
  readonly pdfFileId: string | null;
  readonly createdBy: string | null;
  readonly createdAt: Instant;
}

const ICOLS = `id, lab_org_id, billing_account_id, kind, corrects_invoice_id, invoice_number, period_start_on::text as period_start_on, period_end_on::text as period_end_on,
  currency, subtotal_minor, tax_minor, total_minor, amount_paid_minor, status, issued_at, issued_by, due_on::text as due_on, paid_at, voided_at, void_reason,
  provider_invoice_ref, hosted_invoice_url, pdf_file_id, created_by, created_at`;
function toInvoice(r: Record<string, unknown>): InvoiceRow {
  return {
    id: r['id'] as string, labOrgId: r['lab_org_id'] as string, billingAccountId: r['billing_account_id'] as string, kind: r['kind'] as InvoiceRow['kind'],
    correctsInvoiceId: (r['corrects_invoice_id'] as string | null) ?? null, invoiceNumber: (r['invoice_number'] as string | null) ?? null, periodStartOn: r['period_start_on'] as string,
    periodEndOn: r['period_end_on'] as string, currency: r['currency'] as string, subtotalMinor: r['subtotal_minor'] as bigint, taxMinor: r['tax_minor'] as bigint,
    totalMinor: r['total_minor'] as bigint, amountPaidMinor: r['amount_paid_minor'] as bigint, status: r['status'] as InvoiceStatus, issuedAt: iso(r['issued_at'] as Date | null),
    issuedBy: (r['issued_by'] as string | null) ?? null, dueOn: (r['due_on'] as string | null) ?? null, paidAt: iso(r['paid_at'] as Date | null), voidedAt: iso(r['voided_at'] as Date | null),
    voidReason: (r['void_reason'] as string | null) ?? null, providerInvoiceRef: (r['provider_invoice_ref'] as string | null) ?? null,
    hostedInvoiceUrl: (r['hosted_invoice_url'] as string | null) ?? null, pdfFileId: (r['pdf_file_id'] as string | null) ?? null, createdBy: (r['created_by'] as string | null) ?? null,
    createdAt: isoReq(r['created_at'] as Date),
  };
}

export async function getInvoice(tx: DbTransaction, id: string): Promise<InvoiceRow | null> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(`select ${ICOLS} from labs.invoices where id = $1`, [id]);
  return rows[0] ? toInvoice(rows[0]) : null;
}

export async function listInvoicesForOrg(tx: DbTransaction, labOrgId: string, includeDrafts: boolean): Promise<InvoiceRow[]> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(
    `select ${ICOLS} from labs.invoices where lab_org_id = $1 and ($2 or status <> 'draft') order by coalesce(issued_at, created_at) desc`,
    [labOrgId, includeDrafts],
  );
  return rows.map(toInvoice);
}

export async function draftInvoiceForPeriod(tx: DbTransaction, billingAccountId: string, periodStart: string, periodEnd: string): Promise<InvoiceRow | null> {
  const rows = await sqlOf(tx).unsafe<Record<string, unknown>[]>(
    `select ${ICOLS} from labs.invoices where billing_account_id = $1 and kind = 'invoice' and status = 'draft' and period_start_on = $2::date and period_end_on = $3::date`,
    [billingAccountId, periodStart, periodEnd],
  );
  return rows[0] ? toInvoice(rows[0]) : null;
}

export async function insertInvoice(tx: DbTransaction, i: { labOrgId: string; billingAccountId: string; kind: 'invoice' | 'credit_note'; correctsInvoiceId: string | null; periodStartOn: string; periodEndOn: string; currency: string }): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.invoices (lab_org_id, billing_account_id, kind, corrects_invoice_id, period_start_on, period_end_on, currency)
    values (${i.labOrgId}, ${i.billingAccountId}, ${i.kind}, ${i.correctsInvoiceId}, ${i.periodStartOn}::date, ${i.periodEndOn}::date, ${i.currency}) returning id`;
  return (rows[0] as { id: string }).id;
}

export async function setDraftTotals(tx: DbTransaction, invoiceId: string, subtotal: bigint, tax: bigint, total: bigint): Promise<void> {
  await sqlOf(tx)`update labs.invoices set subtotal_minor = ${b(subtotal)}, tax_minor = ${b(tax)}, total_minor = ${b(total)} where id = ${invoiceId} and status = 'draft'`;
}

export interface InvoiceLineRow {
  readonly id: string;
  readonly projectId: string;
  readonly engagementId: string | null;
  readonly lineType: BillingLineType;
  readonly description: string;
  readonly quantity: bigint;
  readonly quantityUnit: string;
  readonly unitPriceMinor: bigint;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly sowVersionId: string;
  readonly sowClauseKey: string | null;
  readonly practitionerCountBand: string | null;
  readonly isZeroCost: boolean;
  readonly sortOrder: number;
}

export async function listLines(tx: DbTransaction, invoiceId: string): Promise<InvoiceLineRow[]> {
  const rows = await sqlOf(tx)<{ id: string; project_id: string; engagement_id: string | null; line_type: BillingLineType; description: string; quantity: bigint; quantity_unit: string; unit_price_minor: bigint; amount_minor: bigint; currency: string; sow_version_id: string; sow_clause_key: string | null; practitioner_count_band: string | null; is_zero_cost: boolean; sort_order: number }[]>`
    select id, project_id, engagement_id, line_type, description, quantity, quantity_unit, unit_price_minor, amount_minor, currency, sow_version_id, sow_clause_key,
           practitioner_count_band, is_zero_cost, sort_order from labs.invoice_lines where invoice_id = ${invoiceId} order by sort_order`;
  return rows.map((r) => ({ id: r.id, projectId: r.project_id, engagementId: r.engagement_id, lineType: r.line_type, description: r.description, quantity: r.quantity, quantityUnit: r.quantity_unit, unitPriceMinor: r.unit_price_minor, amountMinor: r.amount_minor, currency: r.currency, sowVersionId: r.sow_version_id, sowClauseKey: r.sow_clause_key, practitionerCountBand: r.practitioner_count_band, isZeroCost: r.is_zero_cost, sortOrder: r.sort_order }));
}

export async function insertLine(
  tx: DbTransaction,
  l: { labOrgId: string; invoiceId: string; projectId: string; engagementId: string | null; lineType: string; description: string; quantity: bigint; quantityUnit: string; unitPriceMinor: bigint; amountMinor: bigint; currency: string; sowVersionId: string; sowClauseKey: string | null; practitionerCountBand: string | null; isZeroCost: boolean; sortOrder: number },
): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.invoice_lines (lab_org_id, invoice_id, project_id, engagement_id, line_type, description, quantity, quantity_unit, unit_price_minor, amount_minor,
                                    currency, sow_version_id, sow_clause_key, practitioner_count_band, is_zero_cost, sort_order)
    values (${l.labOrgId}, ${l.invoiceId}, ${l.projectId}, ${l.engagementId}, ${l.lineType}, ${l.description}, ${b(l.quantity)}, ${l.quantityUnit}, ${b(l.unitPriceMinor)},
            ${b(l.amountMinor)}, ${l.currency}, ${l.sowVersionId}, ${l.sowClauseKey}, ${l.practitionerCountBand}, ${l.isZeroCost}, ${l.sortOrder})
    returning id`;
  return (rows[0] as { id: string }).id;
}

export async function linkDraftLineUsage(tx: DbTransaction, labOrgId: string, invoiceLineId: string, usageIds: readonly string[]): Promise<void> {
  if (usageIds.length === 0) return;
  await sqlOf(tx)`insert into labs.draft_line_usage (lab_org_id, invoice_line_id, usage_record_id)
                  select ${labOrgId}, ${invoiceLineId}, u from unnest(${usageIds as string[]}::uuid[]) as u
                  on conflict do nothing`;
}

export async function draftLineUsage(tx: DbTransaction, invoiceId: string): Promise<{ invoiceLineId: string; usageRecordId: string }[]> {
  return sqlOf(tx)<{ invoiceLineId: string; usageRecordId: string }[]>`
    select d.invoice_line_id as "invoiceLineId", d.usage_record_id as "usageRecordId"
      from labs.draft_line_usage d join labs.invoice_lines l on l.id = d.invoice_line_id where l.invoice_id = ${invoiceId}`;
}

export async function insertAllocation(tx: DbTransaction, labOrgId: string, usageRecordId: string, invoiceLineId: string, kind: 'bill' | 'release', reversesAllocationId: string | null): Promise<string> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.usage_allocations (lab_org_id, usage_record_id, invoice_line_id, allocation_kind, reverses_allocation_id)
    values (${labOrgId}, ${usageRecordId}, ${invoiceLineId}, ${kind}, ${reversesAllocationId}) returning id`;
  return (rows[0] as { id: string }).id;
}

/** Unreleased bill allocations of an invoice's lines (to release on void or credit). */
export async function billAllocationsOfInvoice(tx: DbTransaction, invoiceId: string): Promise<{ id: string; usageRecordId: string; invoiceLineId: string }[]> {
  return sqlOf(tx)<{ id: string; usageRecordId: string; invoiceLineId: string }[]>`
    select a.id, a.usage_record_id as "usageRecordId", a.invoice_line_id as "invoiceLineId"
      from labs.usage_allocations a join labs.invoice_lines l on l.id = a.invoice_line_id
     where l.invoice_id = ${invoiceId} and a.allocation_kind = 'bill'
       and not exists (select 1 from labs.usage_allocations r where r.reverses_allocation_id = a.id)`;
}

export async function issueInvoice(tx: DbTransaction, invoiceId: string, issuedBy: string, dueOn: string): Promise<boolean> {
  const rows = await sqlOf(tx)`update labs.invoices set status = 'issued', issued_by = ${issuedBy},
                                due_on = ${dueOn}::date where id = ${invoiceId} and status = 'draft' returning id`;
  return rows.length === 1;
}

export async function setInvoiceStatus(tx: DbTransaction, invoiceId: string, expected: readonly InvoiceStatus[], to: InvoiceStatus, voidReason: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)`
    update labs.invoices set status = ${to},
      paid_at = case when ${to} = 'paid' then now() else paid_at end,
      voided_at = case when ${to} = 'void' then now() else voided_at end,
      void_reason = case when ${to} = 'void' then ${voidReason} else void_reason end,
      lock_version = lock_version + 1
     where id = ${invoiceId} and status = any(${expected as string[]}::text[]) returning id`;
  return rows.length === 1;
}

export async function setProviderInvoice(tx: DbTransaction, invoiceId: string, ref: string, hostedUrl: string | null): Promise<void> {
  await sqlOf(tx)`update labs.invoices set provider_invoice_ref = ${ref}, hosted_invoice_url = ${hostedUrl} where id = ${invoiceId} and provider_invoice_ref is null`;
}

export async function overdueCandidates(tx: DbTransaction, todayLondon: string, limit: number): Promise<{ id: string }[]> {
  return sqlOf(tx)<{ id: string }[]>`select id from labs.invoices where status = 'issued' and kind = 'invoice' and due_on < ${todayLondon}::date order by due_on limit ${limit}`;
}

export async function issuedWithoutProvider(tx: DbTransaction, limit: number): Promise<{ id: string }[]> {
  return sqlOf(tx)<{ id: string }[]>`select id from labs.invoices where status in ('issued','overdue') and provider_invoice_ref is null order by issued_at limit ${limit}`;
}

export async function insertPayment(tx: DbTransaction, p: { labOrgId: string; invoiceId: string; amountMinor: bigint; currency: string; method: string; providerPaymentRef: string | null; webhookInboxId: string | null; receivedAt: Instant; recordedBy: string | null }): Promise<string | null> {
  const rows = await sqlOf(tx)<{ id: string }[]>`
    insert into labs.invoice_payments (lab_org_id, invoice_id, amount_minor, currency, method, provider_payment_ref, webhook_inbox_id, received_at, recorded_by)
    values (${p.labOrgId}, ${p.invoiceId}, ${b(p.amountMinor)}, ${p.currency}, ${p.method}, ${p.providerPaymentRef}, ${p.webhookInboxId}, ${p.receivedAt}, ${p.recordedBy})
    on conflict (provider_payment_ref) do nothing returning id`;
  return rows[0]?.id ?? null;
}

export async function addPaid(tx: DbTransaction, invoiceId: string, amount: bigint): Promise<{ amountPaidMinor: bigint; totalMinor: bigint }> {
  const rows = await sqlOf(tx)<{ amount_paid_minor: bigint; total_minor: bigint }[]>`
    update labs.invoices set amount_paid_minor = amount_paid_minor + ${b(amount)}, lock_version = lock_version + 1 where id = ${invoiceId}
    returning amount_paid_minor, total_minor`;
  const r = rows[0] as { amount_paid_minor: bigint; total_minor: bigint };
  return { amountPaidMinor: r.amount_paid_minor, totalMinor: r.total_minor };
}

export async function listPayments(tx: DbTransaction, invoiceId: string): Promise<{ id: string; amountMinor: bigint; method: string; receivedAt: Instant }[]> {
  const rows = await sqlOf(tx)<{ id: string; amount_minor: bigint; method: string; received_at: Date }[]>`
    select id, amount_minor, method, received_at from labs.invoice_payments where invoice_id = ${invoiceId} order by received_at`;
  return rows.map((r) => ({ id: r.id, amountMinor: r.amount_minor, method: r.method, receivedAt: isoReq(r.received_at) }));
}

/** Billing summary inputs (GetBillingSummary): issued/paid totals by month and project, committed SOW totals. */
export async function spendByProjectMonth(tx: DbTransaction, labOrgId: string): Promise<{ projectId: string; month: string; currency: string; amountMinor: bigint }[]> {
  return sqlOf(tx)<{ projectId: string; month: string; currency: string; amountMinor: bigint }[]>`
    select l.project_id as "projectId", to_char(i.period_start_on, 'YYYY-MM') as month, l.currency,
           sum(case when i.kind = 'credit_note' then -l.amount_minor else l.amount_minor end)::bigint as "amountMinor"
      from labs.invoice_lines l join labs.invoices i on i.id = l.invoice_id and i.lab_org_id = l.lab_org_id
     where l.lab_org_id = ${labOrgId} and i.status in ('issued','overdue','paid')
     group by l.project_id, to_char(i.period_start_on, 'YYYY-MM'), l.currency
     order by month`;
}

export async function committedByProject(tx: DbTransaction, labOrgId: string): Promise<{ projectId: string; currency: string; totalMinor: bigint | null }[]> {
  return sqlOf(tx)<{ projectId: string; currency: string; totalMinor: bigint | null }[]>`
    select s.project_id as "projectId", v.currency, coalesce(v.price_total_minor, v.price_range_max_minor) as "totalMinor"
      from labs.sows s join labs.sow_versions v on v.id = s.signed_version_id and v.lab_org_id = s.lab_org_id
     where s.lab_org_id = ${labOrgId} and s.status = 'signed'`;
}

/** Re-preparing a draft replaces its lines and their usage links (lines change only while draft). */
export async function clearDraftLines(tx: DbTransaction, invoiceId: string): Promise<void> {
  const sql = sqlOf(tx);
  await sql`delete from labs.draft_line_usage d using labs.invoice_lines l where d.invoice_line_id = l.id and l.invoice_id = ${invoiceId}`;
  await sql`delete from labs.invoice_lines where invoice_id = ${invoiceId}`;
}

/** Usage rows of a project not yet billed on an issued invoice (A-07 control room count). */
export async function countUnbilledUsage(tx: DbTransaction, projectId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`
    select count(*)::int as n from labs.usage_records u
     where u.project_id = ${projectId}
       and not exists (select 1 from labs.usage_allocations b where b.usage_record_id = u.id and b.allocation_kind = 'bill'
                         and not exists (select 1 from labs.usage_allocations r where r.reverses_allocation_id = b.id))`;
  return rows[0]?.n ?? 0;
}
