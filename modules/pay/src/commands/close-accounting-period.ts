/**
 * pay.CloseAccountingPeriod (17 §2.2.7, §3.13): a finance_approver closes a period after a clean ledger-integrity
 * reconciliation. The trial balance hash is stored and the period becomes read-only; a DR (PAY-ADJ period_close)
 * records the close. The export runs after commit (pay.export_journal).
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { sha256Hex, q } from '../infra/db';
import { PAY_ERRORS } from '../domain/errors';
import { guarded, payFail } from './_shared';

export const CloseAccountingPeriod = defineCommand({
  name: 'pay.CloseAccountingPeriod',
  input: z.object({ periodKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), reasoning: z.string().min(10).max(4000) }),
  output: z.object({ periodKey: z.string(), trialBalanceSha256: z.string(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'PAY-ADJ',
  errors: [PAY_ERRORS.periodHasExceptions.code],
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded<{ periodKey: string; trialBalanceSha256: string; decisionRecordId: string }>(async () => {
      const rows = await q(ctx.tx)<{ status: string }[]>`select status from pay.accounting_periods where period_key = ${input.periodKey}`;
      if (!rows[0]) return payFail('notFound');
      if (rows[0].status === 'closed') return payFail('periodNotOpen', { status: 'closed' });
      const blocking = await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from pay.reconciliation_exceptions where severity = 'blocking' and status in ('open','investigating')`;
      if ((blocking[0]?.n ?? 0) > 0) return payFail('periodHasExceptions');
      const tb = await q(ctx.tx)<{ code: string; currency: string; debit: string; credit: string }[]>`
        select a.code, a.currency, sum(case when p.direction = 'debit' then p.amount_minor else 0 end)::text as debit, sum(case when p.direction = 'credit' then p.amount_minor else 0 end)::text as credit
          from pay.journal_postings p join pay.journal_entries e on e.id = p.journal_entry_id join pay.gl_accounts a on a.id = p.gl_account_id
         where e.period_key = ${input.periodKey} group by a.code, a.currency order by a.code, a.currency`;
      const hash = await sha256Hex(JSON.stringify(tb));
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({ action: 'PAY-ADJ/period_close', reasonCode: 'PAY-ADJ/period_close', reasoning: input.reasoning, subject: { type: 'accounting_period', id: input.periodKey }, commitments: ['C5', 'C6'], facts: { trial_balance_sha256: hash } });
        if (!dr.ok) return dr;
        await q(w)`update pay.accounting_periods set status = 'closing' where period_key = ${input.periodKey} and status = 'open'`;
        await q(w)`update pay.accounting_periods set status = 'closed', closed_by = ${ctx.actor.userId}, close_dr_id = ${toUuid(dr.value.decisionRecordId)}, trial_balance_sha256 = ${hash} where period_key = ${input.periodKey} and status = 'closing'`;
        await ctx.recordAudit({ action: 'edit', objectType: 'accounting_period', objectId: input.periodKey, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        return ok({ periodKey: input.periodKey, trialBalanceSha256: hash, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
