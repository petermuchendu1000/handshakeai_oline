/**
 * Lab billing (13 §2.2 billing_accounts…invoice_payments, §3.16, §4.13; C5, X10, D-19, D-33, R-094): usage
 * aggregation into invoice lines priced from the SOW's `unit_prices`, hours rounding (00 §7.1), the invoice status
 * machine and totals. Integer minor units throughout (bigint). Pure.
 */
import { z } from 'zod';
import type { BillingLineType, InvoiceStatus, UsageQuantityUnit } from './enums';
import { practitionerCountBand } from './notices';
import { ENDING_EARLY_CLAUSE_KEY } from './sow';

/** `sow_versions.unit_prices`: `{ line_type: { unit, unit_price_minor } }`. */
export const unitPricesSchema = z.record(
  z.string(),
  z.object({ unit: z.enum(['item', 'hour', 'batch', 'fixed']), unit_price_minor: z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]) }),
);
export type UnitPrices = z.infer<typeof unitPricesSchema>;

export interface UsageRow {
  readonly id: string;
  readonly projectId: string;
  readonly engagementId: string | null;
  readonly lineType: BillingLineType;
  readonly quantity: bigint;
  readonly quantityUnit: UsageQuantityUnit;
  readonly amountMinor: bigint | null;
  readonly currency: string | null;
  readonly sowVersionId: string;
}

export interface DraftLine {
  readonly projectId: string;
  readonly engagementId: string | null;
  readonly lineType: BillingLineType;
  readonly quantity: bigint;
  readonly quantityUnit: 'item' | 'hour_milli' | 'batch' | 'fixed';
  readonly unitPriceMinor: bigint;
  readonly amountMinor: bigint;
  readonly sowVersionId: string;
  readonly sowClauseKey: string | null;
  readonly practitionerCountBand: 'fewer_than_5' | '5_to_19' | '20_plus' | null;
  readonly isZeroCost: boolean;
  readonly usageIds: readonly string[];
}

/** Hours amount per line: `(unit_price × seconds + 1800) / 3600` (13 §4.13 item 2, 00 §7.1 half-up). */
export function hoursAmountMinor(unitPricePerHourMinor: bigint, seconds: bigint): bigint {
  return (unitPricePerHourMinor * seconds + 1800n) / 3600n;
}

/** Seconds → thousandths of an hour for display (`hour_milli`), half-up. */
export function secondsToHourMilli(seconds: bigint): bigint {
  return (seconds * 1000n + 1800n) / 3600n;
}

function priceOf(prices: UnitPrices, lineType: string): bigint | null {
  const p = prices[lineType];
  if (!p) return null;
  return BigInt(p.unit_price_minor);
}

export type PricingFailure = { readonly lineType: BillingLineType; readonly projectId: string };

/**
 * Groups unallocated usage per project × engagement × line type × SOW version and prices each group. Zero-cost
 * rework stays visible as a zero line; wind-down lines carry the "Ending early" clause and a count band, never a
 * person (X10, D-19). Returns the failures when a SOW has no price for a billable line type.
 */
export function aggregateUsage(rows: readonly UsageRow[], pricesBySowVersion: ReadonlyMap<string, UnitPrices>): { lines: DraftLine[]; failures: PricingFailure[] } {
  const groups = new Map<string, UsageRow[]>();
  for (const r of rows) {
    const key = [r.projectId, r.engagementId ?? '-', r.lineType, r.sowVersionId].join('|');
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const lines: DraftLine[] = [];
  const failures: PricingFailure[] = [];
  for (const group of groups.values()) {
    const first = group[0] as UsageRow;
    const prices = pricesBySowVersion.get(first.sowVersionId) ?? {};
    const usageIds = group.map((g) => g.id);
    const base = { projectId: first.projectId, engagementId: first.engagementId, lineType: first.lineType, sowVersionId: first.sowVersionId, usageIds };
    const qty = group.reduce((s, g) => s + g.quantity, 0n);
    switch (first.lineType) {
      case 'rework_zero_cost':
      case 'adjustment': {
        const unit = first.quantityUnit === 'second' ? 'hour_milli' : first.quantityUnit === 'batch' ? 'batch' : first.quantityUnit === 'item' ? 'item' : 'fixed';
        lines.push({ ...base, quantity: unit === 'hour_milli' ? secondsToHourMilli(qty) : qty, quantityUnit: unit, unitPriceMinor: 0n, amountMinor: 0n, sowClauseKey: null, practitionerCountBand: null, isZeroCost: true });
        break;
      }
      case 'wind_down': {
        const amount = group.reduce((s, g) => s + (g.amountMinor ?? 0n), 0n);
        lines.push({ ...base, quantity: 1n, quantityUnit: 'fixed', unitPriceMinor: amount, amountMinor: amount, sowClauseKey: ENDING_EARLY_CLAUSE_KEY, practitionerCountBand: practitionerCountBand(group.length), isZeroCost: false });
        break;
      }
      default: {
        if (first.quantityUnit === 'fixed') {
          const amount = group.reduce((s, g) => s + (g.amountMinor ?? 0n), 0n);
          lines.push({ ...base, quantity: 1n, quantityUnit: 'fixed', unitPriceMinor: amount, amountMinor: amount, sowClauseKey: null, practitionerCountBand: null, isZeroCost: false });
          break;
        }
        const price = priceOf(prices, first.lineType);
        if (price === null) {
          failures.push({ lineType: first.lineType, projectId: first.projectId });
          break;
        }
        if (first.quantityUnit === 'second') {
          lines.push({ ...base, quantity: secondsToHourMilli(qty), quantityUnit: 'hour_milli', unitPriceMinor: price, amountMinor: hoursAmountMinor(price, qty), sowClauseKey: null, practitionerCountBand: null, isZeroCost: false });
        } else {
          lines.push({ ...base, quantity: qty, quantityUnit: first.quantityUnit === 'batch' ? 'batch' : 'item', unitPriceMinor: price, amountMinor: price * qty, sowClauseKey: null, practitionerCountBand: null, isZeroCost: false });
        }
      }
    }
  }
  return { lines, failures };
}

export function invoiceTotals(lines: readonly { amountMinor: bigint }[], taxMinor = 0n): { subtotalMinor: bigint; taxMinor: bigint; totalMinor: bigint } {
  const subtotalMinor = lines.reduce((s, l) => s + l.amountMinor, 0n);
  return { subtotalMinor, taxMinor, totalMinor: subtotalMinor + taxMinor };
}

export const INVOICE_TRANSITIONS: readonly (readonly [InvoiceStatus, InvoiceStatus])[] = [
  ['draft', 'issued'],
  ['draft', 'void'],
  ['issued', 'paid'],
  ['issued', 'overdue'],
  ['overdue', 'paid'],
  ['issued', 'void'],
  ['overdue', 'void'],
];

export function isInvoiceTransitionAllowed(from: InvoiceStatus, to: InvoiceStatus): boolean {
  return INVOICE_TRANSITIONS.some(([f, t]) => f === from && t === to);
}

/** The first day of the billing period containing a civil date. */
export function billingPeriodOn(civil: string): string {
  return `${civil.slice(0, 7)}-01`;
}

/** Due date = issue date + payment terms (civil days). */
export function dueOn(issuedOn: string, paymentTermsDays: number): string {
  const ms = Date.parse(`${issuedOn}T00:00:00Z`) + paymentTermsDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** A billing account is complete enough to issue against (LABS.BILLING_ACCOUNT_INCOMPLETE). */
export function billingAccountProblems(a: { billingEntityName: string; billingAddress: Record<string, unknown>; billingContactEmails: readonly string[] }): string[] {
  const out: string[] = [];
  if (a.billingEntityName.trim().length === 0) out.push('billing_entity_name');
  if (Object.keys(a.billingAddress).length === 0) out.push('billing_address');
  if (a.billingContactEmails.length === 0) out.push('billing_contact_emails');
  return out;
}

/** Hours usage from a closed work session (R-094): focused + credited seconds. */
export function sessionBillableSeconds(focusedSeconds: number, creditedSeconds: number): bigint {
  return BigInt(Math.max(0, focusedSeconds)) + BigInt(Math.max(0, creditedSeconds));
}

/** Which billing line a closed session becomes under a per-hour SOW. */
export function sessionLineType(isRework: boolean, reworkAtOurCost: boolean): BillingLineType {
  return isRework && reworkAtOurCost ? 'rework_zero_cost' : 'production_hours';
}

/** Price models that bill a usage source (RecordUsage "SOW price model bills this source"). */
export function priceModelBills(priceModel: string, source: 'hours' | 'items' | 'batches'): boolean {
  if (priceModel === 'mixed') return true;
  if (priceModel === 'per_hour') return source === 'hours';
  if (priceModel === 'per_item') return source === 'items' || source === 'batches';
  return false;
}
