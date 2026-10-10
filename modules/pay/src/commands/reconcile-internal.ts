/**
 * pay.ReconcileInternal (17 §4.12; nightly and at prepare): internal integrity checks that need no provider — ledger
 * balance per entry, sub-ledger balances vs line sums, Work log vs lines, and statement re-derivation (C6). Each kind
 * opens exceptions by dedupe key; `work_log_missing_accrual` is re-accrued by the subscriber and resolves.
 */
import { PayReconciliationExceptionRaised } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { dedupeKey, severityOf } from '../domain/reconciliation';
import type { ReconExceptionType } from '../domain/types';
import { newId, q } from '../infra/db';
import { WorkListClosedSessions } from '../infra/upstream';
import { finishReconRun, openReconRun, upsertReconException } from '../infra/reconciliation';
import { guarded } from './_shared';

export const RECONCILE_INTERNAL_JOB = 'pay.reconcile_internal';

export const ReconcileInternal = defineCommand({
  name: 'pay.ReconcileInternal',
  input: z.object({ kind: z.enum(['ledger_integrity', 'subledger_vs_lines', 'work_log_vs_lines', 'statement_rederivation']), windowStartAt: z.string().optional(), windowEndAt: z.string().optional() }),
  output: z.object({ reconciliationRunId: z.uuid(), exceptions: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RECONCILE_INTERNAL_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ reconciliationRunId: string; exceptions: number }>(async () => {
      // Work log sessions are read before asWriter (the query runs as the caller, never writer_pay).
      const start = input.windowStartAt ?? new Date(Date.parse(ctx.now) - 2 * 86_400_000).toISOString();
      const end = input.windowEndAt ?? ctx.now;
      const closed = input.kind === 'work_log_vs_lines' ? await ctx.query(WorkListClosedSessions, ctx.tx, { from: start, to: end }) : null;
      if (closed && !closed.ok) return closed;
      return ctx.asWriter('pay', async (w) => {
        const runId = newId(ctx.now);
        await openReconRun(w, { id: runId, kind: input.kind, providerAccountId: null, windowStartAt: start, windowEndAt: end, startedAt: ctx.now });
        let exceptions = 0;
        const raise = async (type: ReconExceptionType, object: string, practitionerId: string | null, expected: bigint | null, actual: bigint | null, currency: string | null) => {
          const r = await upsertReconException(w, { reconciliationRunId: runId, exceptionType: type, severity: severityOf(type), dedupeKey: dedupeKey(type, object), providerAccountId: null, payoutAttemptId: null, providerReportLineId: null, practitionerId, expectedMinor: expected, actualMinor: actual, currency, at: ctx.now });
          exceptions++;
          if (r.isNew && severityOf(type) === 'blocking') {
            const e = await ctx.emit(PayReconciliationExceptionRaised, { exception_id: formatTypedId('rex', r.id), type, severity: 'blocking', ...(practitionerId ? { practitioner_id: practitionerId } : {}) }, { aggregateId: r.id });
            if (!e.ok) throw new Error(e.error.code);
          }
        };
        if (input.kind === 'statement_rederivation') {
          const bad = await q(w)<{ statement_id: string }[]>`select statement_id from pay.statements_failing_rederivation(${start}::timestamptz)`;
          for (const b of bad) await raise('statement_hash_mismatch', b.statement_id, null, null, null, null);
        } else if (input.kind === 'subledger_vs_lines') {
          // Per practitioner, currency and status account: liability balance = Σ line amounts by status (credit lines).
          const diffs = await q(w)<{ practitioner_id: string; currency: string; code: string; expected: string; actual: string }[]>`
            with sums as (
              select s.practitioner_id, s.currency,
                     case s.status when 'submitted' then '2010' when 'held' then '2030' when 'included' then '2040'
                          when 'accepted' then '2020' when 'released' then '2020' when 'carried_forward' then '2020' end as code,
                     sum(case when l.direction = 'credit' then l.amount_minor else 0 end)::bigint as sum_minor
                from pay.pay_line_states s join pay.pay_lines l on l.id = s.pay_line_id
               where s.status in ('submitted','accepted','released','carried_forward','held','included')
               group by s.practitioner_id, s.currency, code),
            bals as (
              select a.practitioner_id, a.currency, a.code, sum(b.balance_minor)::bigint as bal_minor
                from pay.gl_accounts a join pay.gl_account_balances b on b.gl_account_id = a.id
               where a.code in ('2010','2020','2030','2040') and a.practitioner_id is not null
               group by a.practitioner_id, a.currency, a.code)
            select coalesce(s.practitioner_id, b.practitioner_id) as practitioner_id, coalesce(s.currency, b.currency) as currency,
                   coalesce(s.code, b.code) as code, coalesce(s.sum_minor, 0)::text as expected, coalesce(b.bal_minor, 0)::text as actual
              from sums s full outer join bals b on s.practitioner_id = b.practitioner_id and s.currency = b.currency and s.code = b.code
             where coalesce(s.sum_minor, 0) <> coalesce(b.bal_minor, 0)`;
          for (const d of diffs) await raise('subledger_mismatch', `${d.practitioner_id}:${d.currency}:${d.code}`, d.practitioner_id, BigInt(d.expected), BigInt(d.actual), d.currency.trim());
        } else if (input.kind === 'work_log_vs_lines' && closed && closed.ok) {
          for (const s of closed.value) {
            if (s.creditedSeconds === 0) continue;
            const has = await q(w)<{ n: number }[]>`select count(*)::int as n from pay.pay_lines where source_type = 'work_session' and source_id = ${s.workSessionId}`;
            if ((has[0]?.n ?? 0) === 0) await raise('work_log_missing_accrual', s.workSessionId, s.practitionerId, null, null, null);
          }
        } else if (input.kind === 'ledger_integrity') {
          const bad = await q(w)<{ id: string }[]>`
            select e.id from pay.journal_entries e join pay.journal_postings p on p.journal_entry_id = e.id
             group by e.id having sum(case when p.direction = 'debit' then p.amount_minor else -p.amount_minor end) <> 0`;
          for (const b of bad) await raise('ledger_unbalanced', b.id, null, null, null, null);
        }
        await finishReconRun(w, runId, exceptions > 0 ? 'completed_with_exceptions' : 'completed', 0, exceptions, ctx.now);
        return ok({ reconciliationRunId: runId, exceptions });
      });
    }),
});

