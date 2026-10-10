/** Late-pay incidents (17 §2.2.3 late_pay_incidents, §3.12, §4.7; C5, D-28). */
import { PayLatePayDetected } from '@pantheons/contracts/pay';
import { formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import type { LateCause } from '../domain/types';
import { q, type Tx } from '../infra/db';
import type { HoldRow } from './_holds';
import { readParameter } from './_shared';

export const LATE_PARAMETER_KEYS = ['C5.late_credit_bps_per_business_day', 'C5.late_credit_minimum_minor', 'C5.late_credit_cap_bps', 'C5.late_credit_applies_to_released_holds'] as const;

/** Values and versions at detection; a key 25 has not set is recorded as null (the credit is computed when it is). */
export async function lateParameterSnapshot(ctx: Pick<CommandContext, 'query' | 'tx' | 'getParameter' | 'now'>): Promise<Record<string, { value: unknown; version: number } | null>> {
  const out: Record<string, { value: unknown; version: number } | null> = {};
  for (const k of LATE_PARAMETER_KEYS) {
    const r = await readParameter(ctx, k);
    out[k] = r.ok ? { value: r.value.value, version: r.value.versionNo } : null;
  }
  return out;
}

export interface LateSpec {
  readonly practitionerId: string;
  readonly subjectType: 'pay_run_item' | 'hold_release';
  readonly payRunItemId: string | null;
  readonly holdId: string | null;
  readonly scheduledPayOn: string;
  readonly affectedAmountMinor: bigint;
  readonly currency: string;
  readonly cause: LateCause;
  readonly snapshot?: Record<string, unknown>;
}

/** Opens an incident once per item or hold (unique indexes); `pay.late_pay.detected` drives S-27.3. */
export async function openLateIncident(ctx: CommandContext, w: Tx, s: LateSpec): Promise<Result<{ incidentId: string | null }>> {
  if (s.affectedAmountMinor <= 0n) return ok({ incidentId: null });
  const rows = await q(w)<{ id: string }[]>`
    insert into pay.late_pay_incidents (practitioner_id, subject_type, pay_run_item_id, hold_id, scheduled_pay_on, affected_amount_minor, currency, cause, compensable, parameter_snapshot)
    values (${s.practitionerId}, ${s.subjectType}, ${s.payRunItemId}, ${s.holdId}, ${s.scheduledPayOn}, ${s.affectedAmountMinor.toString()}, ${s.currency}, ${s.cause}, true,
            ${q(w).json((s.snapshot ?? {}) as never)})
    on conflict do nothing returning id`;
  const id = rows[0]?.id ?? null;
  if (id === null) return ok({ incidentId: null });
  const e = await ctx.emit(PayLatePayDetected, { incident_id: formatTypedId('lpi', id), scheduled_pay_on: s.scheduledPayOn, cause: s.cause }, { aggregateId: id, subjectPractitionerId: s.practitionerId });
  if (!e.ok) return e;
  return ok({ incidentId: id });
}

/**
 * A released hold paid after the date its lines would have been paid (17 §4.7 item 3, when
 * `C5.late_credit_applies_to_released_holds`): the first scheduled run date after activation that has passed.
 * The parameter is read before this call; when it cannot be read the incident is opened anyway (the credit itself
 * waits for the parameters), the conservative reading of C5.
 */
export async function maybeLateForReleasedHold(ctx: CommandContext, w: Tx, hold: HoldRow, amountMinor: bigint): Promise<Result<{ incidentId: string | null }>> {
  if (hold.activatedAt === null) return ok({ incidentId: null });
  const missed = await q(w)<{ d: Date }[]>`
    select min(c.scheduled_pay_on) as d from pay.pay_cycles c
     where c.scheduled_pay_on >= (${hold.activatedAt}::timestamptz at time zone 'UTC')::date and c.scheduled_pay_on < (${ctx.now}::timestamptz at time zone 'UTC')::date`;
  const d = missed[0]?.d;
  if (!d) return ok({ incidentId: null });
  return openLateIncident(ctx, w, { practitionerId: hold.practitionerId, subjectType: 'hold_release', payRunItemId: null, holdId: hold.id, scheduledPayOn: d.toISOString().slice(0, 10), affectedAmountMinor: amountMinor, currency: hold.currency, cause: 'released_hold' });
}

/**
 * Credits one open, compensable incident whose item is in payment (shared by IssueLateCompensation and the daily
 * sweep). Returns the credit line id, or null when the parameters are unset or the item has not been sent. Reads the
 * snapshot taken on the incident; business days from the published pay date to the pay date.
 */
export async function creditIncident(
  ctx: CommandContext, w: Tx,
  inc: { id: string; practitionerId: string; payRunItemId: string | null; scheduledPayOn: string; affectedAmountMinor: bigint; currency: string; snapshot: Record<string, { value: unknown } | null> },
  helpers: { lateCredit: (a: bigint, d: number, p: { bpsPerBusinessDay: number; capBps: number; minimumMinor: bigint }) => bigint; businessDays: (from: string, to: string) => number; accrue: (spec: { practitionerId: string; sourceId: string; amountMinor: bigint; currency: string }) => Promise<{ ok: true; value: { id: string } } | { ok: false; error: unknown }> },
): Promise<{ creditLineId: string | null; creditMinor: bigint; days: number }> {
  const bps = inc.snapshot['C5.late_credit_bps_per_business_day']?.value;
  const cap = inc.snapshot['C5.late_credit_cap_bps']?.value;
  const min = inc.snapshot['C5.late_credit_minimum_minor']?.value;
  if (bps == null || cap == null || min == null) return { creditLineId: null, creditMinor: 0n, days: 0 };
  const paidRows = inc.payRunItemId ? await q(w)<{ d: Date | null }[]>`select max(paid_at) as d from pay.payout_attempts a where a.pay_run_item_id = ${inc.payRunItemId} and a.status = 'paid'` : [];
  const paidOn = paidRows[0]?.d ? paidRows[0].d.toISOString().slice(0, 10) : ctx.now.slice(0, 10);
  const days = helpers.businessDays(inc.scheduledPayOn, paidOn);
  const credit = helpers.lateCredit(inc.affectedAmountMinor, days, { bpsPerBusinessDay: Number(bps), capBps: Number(cap), minimumMinor: BigInt(min as string | number) });
  if (credit <= 0n) return { creditLineId: null, creditMinor: 0n, days };
  const line = await helpers.accrue({ practitionerId: inc.practitionerId, sourceId: inc.id, amountMinor: credit, currency: inc.currency });
  if (!line.ok) return { creditLineId: null, creditMinor: 0n, days };
  await q(w)`update pay.late_pay_incidents set status = 'credited', credit_line_id = ${line.value.id}, accrued_credit_minor = ${credit.toString()}, business_days_late = ${days}, paid_on = ${paidOn} where id = ${inc.id} and status = 'open'`;
  return { creditLineId: line.value.id, creditMinor: credit, days };
}
