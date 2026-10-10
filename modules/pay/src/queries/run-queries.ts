/**
 * Pay-run console reads (17 §5.2; A-16, A-17). ListPayRuns is the A-16 strip (schedule, runs, on-time, reconciliation,
 * kill switch); GetPayRun is A-17 (one run with its items, exceptions and line-type summary). Staff with pay:read.
 */
import { GetPayRun, ListPayRuns } from '@pantheons/contracts/pay';
import { defineQuery, ok } from '@pantheons/kernel';
import { q } from '../infra/db';
import { upcomingCycles } from '../commands/_schedule';
import { canReadPay } from './_shared';

function runSummary(r: Record<string, unknown>) {
  return {
    payRunId: r['id'] as string, kind: r['kind'] as 'scheduled' | 'ad_hoc', adHocPurpose: (r['ad_hoc_purpose'] as string | null) ?? null, cycleId: (r['cycle_id'] as string | null) ?? null,
    scheduledPayOn: (r['scheduled_pay_on'] as Date).toISOString().slice(0, 10), status: r['status'] as never,
    practitionerCount: r['practitioner_count'] as number, totals: ((r['totals'] as { currency: string; amountMinor: string }[]) ?? []),
    failures: r['failures'] as number, lateLines: 0, wasLate: r['was_late'] as boolean, readyBy: (r['ready_by'] as string | null) ?? null, approvedBy: (r['approved_by'] as string | null) ?? null,
    approvedAt: r['approved_at'] ? (r['approved_at'] as Date).toISOString() : null, openBlocking: r['open_blocking'] as number, openWarnings: r['open_warnings'] as number,
  };
}

const RUN_SUMMARY_COLS = `r.id, r.kind, r.ad_hoc_purpose, r.cycle_id, r.scheduled_pay_on, r.status, r.totals, r.was_late, r.ready_by, r.approved_by, r.approved_at,
  (select count(distinct practitioner_id)::int from pay.pay_run_items i where i.pay_run_id = r.id and i.status <> 'excluded') as practitioner_count,
  (select count(*)::int from pay.pay_run_items i where i.pay_run_id = r.id and i.status = 'failed') as failures,
  (select count(*)::int from pay.pay_run_exceptions e where e.pay_run_id = r.id and e.status = 'open' and e.severity = 'blocking') as open_blocking,
  (select count(*)::int from pay.pay_run_exceptions e where e.pay_run_id = r.id and e.status = 'open' and e.severity = 'warning') as open_warnings`;

export const listPayRunsQuery = defineQuery(ListPayRuns, {
  authorize: (actor) => canReadPay(actor),
  handler: async (ctx, input) => {
    const runs = await q(ctx.tx).unsafe<Record<string, unknown>[]>(`select ${RUN_SUMMARY_COLS} from pay.pay_runs r order by r.scheduled_pay_on desc, r.created_at desc limit $1`, [input.limit] as never);
    const last = await q(ctx.tx)<{ cutoff_at: Date | null }[]>`select max(cutoff_at) as cutoff_at from pay.pay_cycles`;
    const upcoming = await upcomingCycles(ctx, last[0]?.cutoff_at ? last[0].cutoff_at.toISOString() : null, 6);
    const onTime = await q(ctx.tx)<{ runs: number; late_runs: number }[]>`select count(*)::int as runs, count(*) filter (where was_late)::int as late_runs from pay.pay_runs where status in ('sent','partially_failed','settled','late')`;
    const lateCredits = await q(ctx.tx)<{ currency: string; amount: string }[]>`select currency, sum(accrued_credit_minor)::text as amount from pay.late_pay_incidents where status = 'credited' group by currency`;
    const openFailures = await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.pay_run_items where status = 'failed'`;
    const recon = await q(ctx.tx)<{ open: number; blocking: number }[]>`select count(*)::int as open, count(*) filter (where severity = 'blocking')::int as blocking from pay.reconciliation_exceptions where status in ('open','investigating')`;
    const cadence = await ctx.getParameter<string>('pay.cycle_cadence', ctx.now);
    const weekday = await ctx.getParameter<number>('pay.cycle_cutoff_weekday', ctx.now);
    const timeUtc = await ctx.getParameter<string>('pay.cycle_cutoff_time_utc', ctx.now);
    const offset = await ctx.getParameter<number>('pay.pay_day_offset_business_days', ctx.now);
    const flag = await ctx.flags.evaluate(['pay.payouts_enabled'] as const);
    const num = <T>(r: { ok: true; value: { value: unknown } } | { ok: false }): T | null => (r.ok ? (r.value.value as T) : null);
    return ok({
      schedule: { cadence: num<string>(cadence), cutoffWeekday: num<number>(weekday), cutoffTimeUtc: num<string>(timeUtc), payDayOffsetBusinessDays: num<number>(offset), upcoming: upcoming.map((u) => ({ cycleId: '00000000-0000-0000-0000-000000000000', periodStartAt: u.periodStartAt, cutoffAt: u.cutoffAt, scheduledPayOn: u.scheduledPayOn, sendNotBeforeAt: u.sendNotBeforeAt, status: 'open' as const })) },
      runs: runs.map(runSummary),
      onTime: { runs: onTime[0]?.runs ?? 0, lateRuns: onTime[0]?.late_runs ?? 0, lateCredits: lateCredits.map((l) => ({ currency: l.currency.trim(), amountMinor: l.amount })), openFailures: openFailures[0]?.n ?? 0 },
      nextRunChecks: null, reconciliation: { open: recon[0]?.open ?? 0, blocking: recon[0]?.blocking ?? 0 }, payoutsEnabled: flag['pay.payouts_enabled'] === true,
    });
  },
});

export const getPayRunQuery = defineQuery(GetPayRun, {
  authorize: (actor) => canReadPay(actor),
  handler: async (ctx, input) => {
    const rrows = await q(ctx.tx).unsafe<Record<string, unknown>[]>(`select ${RUN_SUMMARY_COLS}, r.send_not_before_at, r.inputs_sha256, r.ready_at, r.approval_dr_id, r.checks, r.funding, r.sent_at, r.settled_at from pay.pay_runs r where r.id = $1`, [input.payRunId]);
    const r = rrows[0];
    if (!r) return ok({ run: { ...runSummary({ scheduled_pay_on: new Date(), id: input.payRunId }) } as never, lineTypeSummary: [], items: [], exceptions: [], statementsPublished: 0 } as never);
    const items = await q(ctx.tx)<Record<string, unknown>[]>`
      select i.id, i.practitioner_id, i.provider_account_id, i.currency, i.credit_minor::text as credit, i.debit_minor::text as debit, i.net_amount_minor::text as net, i.line_count, i.status, i.exclusion_reason,
             (select a.status from pay.payout_attempts a where a.pay_run_item_id = i.id order by a.attempt_no desc limit 1) as attempt_status,
             (select a.attempt_no from pay.payout_attempts a where a.pay_run_item_id = i.id order by a.attempt_no desc limit 1) as attempt_no,
             (select a.failure_class from pay.payout_attempts a where a.pay_run_item_id = i.id order by a.attempt_no desc limit 1) as failure_class,
             (select r2.rail from pay.payout_methods m join pay.pay_rails r2 on r2.id = m.pay_rail_id where m.id = i.payout_method_id) as rail
        from pay.pay_run_items i where i.pay_run_id = ${input.payRunId} order by i.practitioner_id`;
    const exceptions = await q(ctx.tx)<Record<string, unknown>[]>`select id, exception_type, severity, status, resolution, pay_run_item_id, pay_line_id, resolution_note, resolved_by from pay.pay_run_exceptions where pay_run_id = ${input.payRunId} order by severity, exception_type`;
    const summaryRows = await q(ctx.tx)<{ line_type: string; currency: string; count: number; amount: string }[]>`
      select l.line_type, l.currency, count(*)::int as count, sum(l.amount_minor)::text as amount from pay.pay_run_item_lines x join pay.pay_run_items i on i.id = x.pay_run_item_id join pay.pay_lines l on l.id = x.pay_line_id where i.pay_run_id = ${input.payRunId} group by l.line_type, l.currency order by l.line_type`;
    const statements = await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.statements where pay_run_id = ${input.payRunId}`;
    return ok({
      run: { ...runSummary(r), sendNotBeforeAt: (r['send_not_before_at'] as Date).toISOString(), inputsSha256: (r['inputs_sha256'] as string | null) ?? null, readyAt: r['ready_at'] ? (r['ready_at'] as Date).toISOString() : null, approvalDrId: (r['approval_dr_id'] as string | null) ?? null, checks: (r['checks'] as Record<string, unknown>) ?? {}, funding: ((r['funding'] as Record<string, unknown>[]) ?? []), sentAt: r['sent_at'] ? (r['sent_at'] as Date).toISOString() : null, settledAt: r['settled_at'] ? (r['settled_at'] as Date).toISOString() : null },
      lineTypeSummary: summaryRows.map((s) => ({ lineType: s.line_type as never, currency: s.currency.trim(), count: s.count, amountMinor: s.amount })),
      items: items.map((i) => ({ payRunItemId: i['id'] as string, practitionerId: i['practitioner_id'] as string, practitionerRef: (i['practitioner_id'] as string).slice(0, 8), countryCode: null, rail: (i['rail'] as string | null) ?? null, currency: (i['currency'] as string).trim(), creditMinor: i['credit'] as string, debitMinor: i['debit'] as string, netMinor: i['net'] as string, lineCount: i['line_count'] as number, status: i['status'] as string, exclusionReason: (i['exclusion_reason'] as string | null) ?? null, attemptStatus: (i['attempt_status'] as string | null) ?? null, attemptNo: (i['attempt_no'] as number | null) ?? null, failureClass: (i['failure_class'] as string | null) ?? null })),
      exceptions: exceptions.map((e) => ({ exceptionId: e['id'] as string, type: e['exception_type'] as string, severity: e['severity'] as 'blocking' | 'warning', status: e['status'] as 'open' | 'resolved', resolution: (e['resolution'] as string | null) ?? null, payRunItemId: (e['pay_run_item_id'] as string | null) ?? null, payLineId: (e['pay_line_id'] as string | null) ?? null, note: (e['resolution_note'] as string | null) ?? null, resolvedBy: (e['resolved_by'] as string | null) ?? null })),
      statementsPublished: statements[0]?.n ?? 0,
    });
  },
});
