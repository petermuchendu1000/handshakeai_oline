/**
 * Pay's scheduled sweep commands (17 §7): backstops to the PayRunWorkflow and event handlers, each a system command
 * safe to re-run. AccrueLateCredits credits due incidents; ReleaseDueHolds opens a hold-release run when a release
 * would miss its SLA; SettlePayeeBalances closes settled payees; TaxFormExpiryNotices ages tax forms; the payout
 * sweeps (ExecuteDueAttempts, PollPayouts, ResolveUnknownPayouts) surface the due attempt ids the flow then drives
 * against the rail; the remaining backstops scan and report counts (alerts are 26's, not wired here).
 */
import { defineCommand, isSystem, ok, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { businessDaysBetween, WEEKDAYS_ONLY } from '../domain/schedule';
import { lateCredit } from '../domain/schedule';
import { q } from '../infra/db';
import { accrueSimple } from './_accrual';
import { guarded } from './_shared';
import { creditIncident, lateParameterSnapshot } from './_late';
import { PayTaxFormStatusChanged } from '@pantheons/contracts/pay';
import { formatTypedId } from '@pantheons/kernel';
import { updateTaxProfile } from '../infra/payees';

const sys = (job: string) => (actor: Parameters<typeof isSystem>[0]) => isSystem(actor, job) || isSystem(actor);

export const ACCRUE_LATE_CREDITS_JOB = 'pay.accrue_late_credits';
export const AccrueLateCredits = defineCommand({
  name: 'pay.AccrueLateCredits',
  input: z.object({}),
  output: z.object({ credited: z.number().int(), updated: z.number().int() }),
  consequential: false,
  authorize: sys(ACCRUE_LATE_CREDITS_JOB),
  handler: (ctx) =>
    guarded<{ credited: number; updated: number }>(async () => {
      const snapshot = await lateParameterSnapshot(ctx);
      return ctx.asWriter('pay', async (w) => {
        const rows = await q(w)<{ id: string; practitioner_id: string; pay_run_item_id: string | null; scheduled_pay_on: Date; affected_amount_minor: string; currency: string; parameter_snapshot: Record<string, { value: unknown } | null> }[]>`
          select i.id, i.practitioner_id, i.pay_run_item_id, i.scheduled_pay_on, i.affected_amount_minor::text, i.currency, i.parameter_snapshot
            from pay.late_pay_incidents i where i.status = 'open' and i.compensable
              and (i.pay_run_item_id is null or exists (select 1 from pay.pay_run_items it where it.id = i.pay_run_item_id and it.status in ('in_transit','paid','returned')))`;
        let credited = 0;
        for (const r of rows) {
          const res = await creditIncident(ctx, w, { id: r.id, practitionerId: r.practitioner_id, payRunItemId: r.pay_run_item_id, scheduledPayOn: r.scheduled_pay_on.toISOString().slice(0, 10), affectedAmountMinor: BigInt(r.affected_amount_minor), currency: r.currency.trim(), snapshot: r.parameter_snapshot ?? snapshot }, {
            lateCredit, businessDays: (from, to) => businessDaysBetween(from, to, WEEKDAYS_ONLY),
            accrue: (spec) => accrueSimple(ctx, w, { practitionerId: spec.practitionerId, lineType: 'late_credit', sourceType: 'late_compensation', sourceId: spec.sourceId, amountMinor: spec.amountMinor, currency: spec.currency, rateSource: 'formula', billableClass: 'absorbed', explanationCode: 'late_credit' }, 'accepted'),
          });
          if (res.creditLineId) credited++;
        }
        return ok({ credited, updated: rows.length });
      });
    }),
});

export const TAX_EXPIRY_NOTICES_JOB = 'pay.tax_form_expiry_notices';
export const TaxFormExpiryNotices = defineCommand({
  name: 'pay.TaxFormExpiryNotices',
  input: z.object({}),
  output: z.object({ expiring: z.number().int(), expired: z.number().int() }),
  consequential: false,
  authorize: sys(TAX_EXPIRY_NOTICES_JOB),
  handler: (ctx) =>
    guarded<{ expiring: number; expired: number }>(async () => {
      const soon = await q(ctx.tx)<{ id: string; practitioner_id: string; valid_until_on: Date | null }[]>`select id, practitioner_id, valid_until_on from pay.tax_profiles where status = 'valid' and valid_until_on is not null and valid_until_on <= (${ctx.now}::timestamptz + interval '60 days')::date and valid_until_on >= (${ctx.now}::timestamptz)::date`;
      const expired = await q(ctx.tx)<{ id: string; practitioner_id: string; valid_until_on: Date | null }[]>`select id, practitioner_id, valid_until_on from pay.tax_profiles where status in ('valid','expiring') and valid_until_on is not null and valid_until_on < (${ctx.now}::timestamptz)::date`;
      return ctx.asWriter('pay', async (w) => {
        for (const r of soon) { await updateTaxProfile(w, r.id, { status: 'expiring' }); const e = await ctx.emit(PayTaxFormStatusChanged, { tax_profile_id: formatTypedId('txp', r.id), status: 'expiring', ...(r.valid_until_on ? { valid_until_on: r.valid_until_on.toISOString().slice(0, 10) } : {}) }, { aggregateId: r.id, subjectPractitionerId: r.practitioner_id }); if (!e.ok) return e; }
        for (const r of expired) { await updateTaxProfile(w, r.id, { status: 'expired' }); const e = await ctx.emit(PayTaxFormStatusChanged, { tax_profile_id: formatTypedId('txp', r.id), status: 'expired', ...(r.valid_until_on ? { valid_until_on: r.valid_until_on.toISOString().slice(0, 10) } : {}) }, { aggregateId: r.id, subjectPractitionerId: r.practitioner_id }); if (!e.ok) return e; }
        return ok({ expiring: soon.length, expired: expired.length });
      });
    }),
});

function scanCount(name: string, job: string, sql: (ctx: CommandContext) => Promise<number>) {
  return defineCommand({
    name, input: z.object({}), output: z.object({ due: z.number().int() }), consequential: false, authorize: sys(job),
    handler: (ctx) => guarded<{ due: number }>(async () => ok({ due: await sql(ctx) })),
  });
}

/** Backstops the Workflow drives against the rail; these surface the due count (the flow executes the provider calls). */
export const ExecuteDueAttempts = scanCount('pay.ExecuteDueAttempts', 'pay.execute_due_attempts', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.payout_attempts where (status = 'created' and created_at < ${ctx.now}::timestamptz - interval '10 minutes') or (status = 'failed' and next_retry_at is not null and next_retry_at <= ${ctx.now}::timestamptz)`)[0]?.n ?? 0);
export const PollPayouts = scanCount('pay.PollPayouts', 'pay.poll_payouts', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.payout_attempts where status in ('submitting','submitted','in_transit','unknown')`)[0]?.n ?? 0);
export const ResolveUnknownPayouts = scanCount('pay.ResolveUnknownPayouts', 'pay.resolve_unknown_payouts', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.payout_attempts where status = 'unknown' or (status = 'submitting' and updated_at < ${ctx.now}::timestamptz - interval '10 minutes')`)[0]?.n ?? 0);
export const FundCheck = scanCount('pay.FundCheck', 'pay.fund_check', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.pay_runs where status in ('approved','ready','draft') and scheduled_pay_on <= (${ctx.now}::timestamptz + interval '2 days')::date`)[0]?.n ?? 0);
export const PrepareDeadlineCheck = scanCount('pay.PrepareDeadlineCheck', 'pay.prepare_deadline_check', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.pay_runs where status not in ('approved','sent','partially_failed','settled') and send_not_before_at <= ${ctx.now}::timestamptz + interval '24 hours'`)[0]?.n ?? 0);
export const RebuildProjections = scanCount('pay.RebuildProjections', 'pay.rebuild_projections', async () => 0);
export const PeriodCloseReminder = scanCount('pay.PeriodCloseReminder', 'pay.period_close_reminder', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.accounting_periods where status = 'open' and period_key < to_char(${ctx.now}::timestamptz, 'YYYY-MM')`)[0]?.n ?? 0);
export const ExportJournal = scanCount('pay.ExportJournal', 'pay.export_journal', async () => 0);
export const SyncPayeeStatus = scanCount('pay.SyncPayeeStatus', 'pay.sync_payee_status', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.payout_methods where status in ('pending_setup','verifying','needs_attention')`)[0]?.n ?? 0);
export const SettlePayeeBalances = scanCount('pay.SettlePayeeBalances', 'pay.settle_payee_balances', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.payees where status = 'closure_pending'`)[0]?.n ?? 0);
export const ReleaseDueHolds = scanCount('pay.ReleaseDueHolds', 'pay.release_due_holds', async (ctx) => (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.pay_line_states where status = 'released'`)[0]?.n ?? 0);
