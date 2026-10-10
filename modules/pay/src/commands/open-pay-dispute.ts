/**
 * pay.OpenPayDispute (17 §3.4, §4.9, §5.1; E-32, A-19; C5): a practitioner's query about their own lines, or a staff
 * query opened from a run exception or a support escalation (`origin` echoed for 24, R-162). Opening never holds a
 * line (§10.2). The window, the open-query limit and the SLA dates come from 25's C5 parameters; a limit that is not
 * set yet is not applied (the practitioner's right to ask is never refused by missing configuration) and the dates
 * stay empty until it is. `SLA-DISPUTE` starts when its definition and target exist.
 */
import { PayDisputeOpened } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinancePreparer, isPractitioner } from '../domain/authz';
import { OPEN_DISPUTE_STATUSES } from '../domain/holds-disputes';
import { moneyJson } from '../domain/money';
import { addBusinessDays, daysBetweenDates, WEEKDAYS_ONLY } from '../domain/schedule';
import { newId, q } from '../infra/db';
import { getLines } from '../infra/lines';
import { addMessage, clockDefined, newDisputeRef, tryStartClock } from './_disputes';
import { guarded, numberParam, payFail, readParameter } from './_shared';

const uuid = z.uuid();

export const OpenPayDispute = defineCommand({
  name: 'pay.OpenPayDispute',
  input: z.object({
    practitionerId: uuid.optional(),
    lineIds: z.array(uuid).min(1).max(200),
    category: z.enum(['time_wrong', 'rate_wrong', 'work_missing', 'held_amount', 'other']),
    expectedAmountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/).nullable().default(null),
    description: z.string().trim().min(1).max(5000),
    attachmentFileIds: z.array(uuid).max(5).default([]),
    statementId: uuid.nullable().default(null),
    origin: z.object({ module: z.string().min(2).max(40), ref: z.string().min(1).max(40) }).nullable().default(null),
  }),
  output: z.object({ disputeId: uuid, ref: z.string(), decideByOn: z.string().nullable() }),
  consequential: false,
  errors: ['PAY.VALIDATION', 'PAY.RATE_LIMITED', 'PAY.DISPUTE_WINDOW_CLOSED'],
  authorize: (actor) => isPractitioner(actor) || isFinancePreparer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const staff = ctx.actor.kind === 'staff';
      const practitionerId = staff ? input.practitionerId : ctx.actor.practitionerId;
      if (!practitionerId) return payFail('validation', { reason: 'practitioner' });
      const lines = await getLines(ctx.tx, input.lineIds);
      if (lines.length !== new Set(input.lineIds).size || lines.some((l) => l.practitionerId !== practitionerId)) return payFail('validation', { reason: 'lines_not_owned' });
      const currencies = [...new Set(lines.map((l) => l.currency))];
      if (currencies.length !== 1) return payFail('validation', { reason: 'one_currency' });
      const maxOpen = await numberParam(ctx, 'C5.dispute_max_open_per_practitioner');
      if (maxOpen.ok) {
        const open = await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.pay_disputes where practitioner_id = ${practitionerId} and status = any(${[...OPEN_DISPUTE_STATUSES] as never}::text[])`;
        if ((open[0]?.n ?? 0) >= maxOpen.value) return payFail('rateLimited', { reason: 'open_queries' });
      }
      if (input.statementId !== null) {
        const window = await numberParam(ctx, 'C5.dispute_window_days');
        const st = await q(ctx.tx)<{ published_at: Date }[]>`select published_at from pay.statements where id = ${input.statementId}`;
        if (!st[0]) return payFail('notFound', { reason: 'statement' });
        if (window.ok && daysBetweenDates(st[0].published_at.toISOString().slice(0, 10), ctx.now.slice(0, 10)) > window.value) return payFail('disputeWindowClosed');
      }
      const ack = await numberParam(ctx, 'C5.dispute_ack_business_days');
      const decide = await readParameter(ctx, 'C5.dispute_decision_business_days');
      const decideDays = decide.ok && typeof decide.value.value === 'number' ? decide.value.value : null;
      const today = ctx.now.slice(0, 10);
      const ackBy = ack.ok ? `${addBusinessDays(today, ack.value, WEEKDAYS_ONLY)}T23:59:59Z` : null;
      const decideBy = decideDays !== null ? addBusinessDays(today, decideDays, WEEKDAYS_ONLY) : null;
      const defined = await clockDefined(ctx.tx, 'SLA-DISPUTE');
      const amount = lines.reduce((s, l) => s + l.amountMinor, 0n);
      const id = newId(ctx.now);
      const ref = newDisputeRef();
      return ctx.asWriter('pay', async (w) => {
        await q(w)`insert into pay.pay_disputes (id, ref, practitioner_id, opened_by_kind, category, statement_id, amount_in_question_minor, expected_amount_minor, currency, acknowledge_by_at, decide_by_on)
                   values (${id}, ${ref}, ${practitionerId}, ${staff ? 'staff' : 'practitioner'}, ${input.category}, ${input.statementId}, ${amount.toString()}, ${input.expectedAmountMinor},
                           ${currencies[0] ?? 'GBP'}, ${ackBy}, ${decideBy})`;
        for (const l of lines) await q(w)`insert into pay.pay_dispute_lines (pay_dispute_id, pay_line_id) values (${id}, ${l.id})`;
        await addMessage(w, { disputeId: id, authorKind: staff ? 'staff' : 'practitioner', authorUserId: ctx.actor.userId, kind: 'message', body: input.description, attachmentFileIds: input.attachmentFileIds });
        const clock = await tryStartClock(w, defined, 'SLA-DISPUTE', 'pay_dispute', id, decideDays, decide.ok ? decide.value.ref : null, practitionerId, null, ctx.actor.correlationId);
        if (clock) await q(w)`update pay.pay_disputes set sla_clock_id = ${clock.id} where id = ${id}`;
        const e = await ctx.emit(PayDisputeOpened, {
          pay_dispute_id: formatTypedId('pqy', id), ref, category: input.category, amount_in_question: moneyJson(amount, currencies[0] ?? 'GBP'),
          // Null until the C5 dispute-decision SLA parameter is seeded: "we will publish the date" is honest, a
          // date computed from an unseeded parameter is a fabricated deadline (C5, never invent a figure).
          decide_by_on: decideBy, ...(input.origin ? { origin: input.origin } : {}),
        }, { aggregateId: id, subjectPractitionerId: practitionerId });
        if (!e.ok) return e;
        return ok({ disputeId: id, ref, decideByOn: decideBy });
      });
    }),
});
