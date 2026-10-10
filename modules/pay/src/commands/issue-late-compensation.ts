/**
 * pay.IssueLateCompensation (17 §4.7; C5, D-28, LG-LATE-COMP): an open, compensable incident whose item has reached
 * `in_transit`/`paid` accrues a `late_credit` line (`lc_v1` from the C5 parameters snapshotted on the incident) that
 * joins the next run. When the C5 parameters are not yet set the incident stays open (the credit is computed when
 * they are). `pay.late_compensation.issued`.
 */
import { PayLateCompensationIssued } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { lateCredit } from '../domain/schedule';
import { moneyJson } from '../domain/money';
import { businessDaysBetween, WEEKDAYS_ONLY } from '../domain/schedule';
import { q } from '../infra/db';
import { getItem } from '../infra/runs';
import { accrueSimple } from './_accrual';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
export const ISSUE_LATE_COMP_JOB = 'pay.accrue_late_credits';

export const IssueLateCompensation = defineCommand({
  name: 'pay.IssueLateCompensation',
  input: z.object({ incidentId: uuid }),
  output: z.object({ incidentId: uuid, creditLineId: uuid.nullable(), creditMinor: z.string().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, ISSUE_LATE_COMP_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ incidentId: string; creditLineId: string | null; creditMinor: string | null }>(async () => {
      const rows = await q(ctx.tx)<{ id: string; practitioner_id: string; subject_type: string; pay_run_item_id: string | null; scheduled_pay_on: Date; affected_amount_minor: string; currency: string; status: string; compensable: boolean; parameter_snapshot: Record<string, { value: unknown } | null> }[]>`
        select id, practitioner_id, subject_type, pay_run_item_id, scheduled_pay_on, affected_amount_minor::text, currency, status, compensable, parameter_snapshot from pay.late_pay_incidents where id = ${input.incidentId}`;
      const inc = rows[0];
      if (!inc) return payFail('notFound');
      if (inc.status !== 'open' || !inc.compensable) return ok({ incidentId: inc.id, creditLineId: null, creditMinor: null });
      // The item must have reached in_transit/paid (money is on its way); until then no credit is due.
      if (inc.pay_run_item_id) {
        const item = await getItem(ctx.tx, inc.pay_run_item_id);
        if (!item || !['in_transit', 'paid', 'returned'].includes(item.status)) return ok({ incidentId: inc.id, creditLineId: null, creditMinor: null });
      }
      const snap = inc.parameter_snapshot ?? {};
      const bps = snap['C5.late_credit_bps_per_business_day']?.value;
      const cap = snap['C5.late_credit_cap_bps']?.value;
      const min = snap['C5.late_credit_minimum_minor']?.value;
      if (bps == null || cap == null || min == null) return ok({ incidentId: inc.id, creditLineId: null, creditMinor: null });
      const payOn = inc.scheduled_pay_on.toISOString().slice(0, 10);
      const paidRows = inc.pay_run_item_id ? await q(ctx.tx)<{ d: Date | null }[]>`select max(paid_at) as d from pay.payout_attempts a where a.pay_run_item_id = ${inc.pay_run_item_id} and a.status = 'paid'` : [];
      const paidOn = paidRows[0]?.d ? paidRows[0].d.toISOString().slice(0, 10) : ctx.now.slice(0, 10);
      const days = businessDaysBetween(payOn, paidOn, WEEKDAYS_ONLY);
      const credit = lateCredit(BigInt(inc.affected_amount_minor), days, { bpsPerBusinessDay: Number(bps), capBps: Number(cap), minimumMinor: BigInt(min as string | number) });
      if (credit <= 0n) return ok({ incidentId: inc.id, creditLineId: null, creditMinor: null });
      return ctx.asWriter('pay', async (w) => {
        const line = await accrueSimple(ctx, w, { practitionerId: inc.practitioner_id, lineType: 'late_credit', sourceType: 'late_compensation', sourceId: inc.id, amountMinor: credit, currency: inc.currency, rateSource: 'formula', billableClass: 'absorbed', explanationCode: 'late_credit' }, 'accepted');
        if (!line.ok) return line;
        await q(w)`update pay.late_pay_incidents set status = 'credited', credit_line_id = ${line.value.id}, accrued_credit_minor = ${credit.toString()}, business_days_late = ${days}, paid_on = ${paidOn} where id = ${inc.id} and status = 'open'`;
        const e = await ctx.emit(PayLateCompensationIssued, { incident_id: formatTypedId('lpi', inc.id), credit: moneyJson(credit, inc.currency), business_days_late: days }, { aggregateId: inc.id, subjectPractitionerId: inc.practitioner_id });
        if (!e.ok) return e;
        return ok({ incidentId: inc.id, creditLineId: line.value.id, creditMinor: credit.toString() });
      });
    }),
});
