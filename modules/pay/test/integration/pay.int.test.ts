/**
 * Module 17 commands and queries against real Postgres (L5, 33 §7.6). Every test runs in one rolled-back transaction.
 * Covers the money path (accrual → acceptance → cycle close → run preparation → two-person approval with statement
 * publication → payout settlement) and corrections by adjustment. Run with `pnpm --filter @pantheons/pay test:int`.
 */
import { afterAll, describe, expect, test } from 'vitest';
import { AccrueWorkTime } from '../../src/commands/accrue-work-time';
import { ApplyPayoutResult } from '../../src/commands/apply-payout-result';
import { ApprovePayRun } from '../../src/commands/approve-pay-run';
import { CloseCycle } from '../../src/commands/close-cycle';
import { CreateAdjustment } from '../../src/commands/create-adjustment';
import { MarkPayRunReady } from '../../src/commands/mark-pay-run-ready';
import { PreparePayRun } from '../../src/commands/prepare-pay-run';
import { SendPayRun } from '../../src/commands/send-pay-run';
import { harness, practitioner, reference, staff, system } from './fixtures';

afterAll(async () => { await harness.closeDb(); });
const { withRollback } = harness;

describe('pay money path', () => {
  test('PAY-I: accrual → accept → close → prepare → ready → approve → statement → paid', async () => {
    await withRollback(async (h) => {
      const ref = await reference(h);
      const pr = await practitioner(h);
      const preparer = await staff(h, ['finance_preparer']);
      const approver = await staff(h, ['finance_approver']);

      // Accrue one hour of qualification time (priced by the published card: £60/h, cap 2h → £60.00 for 1h).
      const workSessionId = crypto.randomUUID();
      const accr = await h.command(AccrueWorkTime, system('pay.on_work_session_closed'), {
        workSessionId, practitionerId: pr.practitionerId, subjectType: 'training_module', subjectId: crypto.randomUUID(),
        paySubject: 'qualification', creditedSeconds: 3600, closedAt: new Date().toISOString(),
      });
      expect(accr.ok).toBe(true);
      if (!accr.ok) return;
      expect(accr.value.lineIds.length).toBeGreaterThan(0);

      // The line is accepted on submission (policy on_submission): balance sits in 2020 (accepted).
      const accepted = await h.sql<{ b: string }>('app_system', `select coalesce(sum(balance_minor),0)::text as b from pay.gl_accounts a join pay.gl_account_balances g on g.gl_account_id = a.id where a.code = '2020' and a.practitioner_id = $1`, [pr.practitionerId]);
      expect(BigInt(accepted[0]!.b)).toBe(6000n);

      // Close the open cycle so the line is payable in a run for that cycle.
      await h.sql('writer_pay', `update pay.pay_cycles set cutoff_at = now() - interval '1 minute' where id = $1`, [ref.cycleId]);
      const closed = await h.command(CloseCycle, system('pay.close_cycle'), {});
      expect(closed.ok).toBe(true);

      // Prepare the run for the closed cycle.
      const prep = await h.command(PreparePayRun, preparer.actor, { cycleId: ref.cycleId, balances: [{ providerAccountId: ref.providerAccountId, availableMinor: '100000' }] });
      expect(prep.ok).toBe(true);
      if (!prep.ok) return;
      expect(prep.value.blockingExceptions).toBe(0);
      const runId = prep.value.payRunId;

      const ready = await h.command(MarkPayRunReady, preparer.actor, { payRunId: runId });
      expect(ready.ok).toBe(true);
      if (!ready.ok) return;

      const approved = await h.command(ApprovePayRun, approver.actor, { payRunId: runId, inputsSha256: ready.value.inputsSha256, reasoning: 'Approved for canary payout', idempotencyKey: 'canary-approve-1' });
      expect(approved.ok).toBe(true);
      if (!approved.ok) return;
      expect(approved.value.statementsPublished).toBe(1);

      // A statement was published and re-derives from its lines (C6: the DB hash check passed on insert).
      const stmt = await h.sql<{ id: string; net_minor: string; document_sha256: string }>('app_system', `select id, net_minor::text, document_sha256 from pay.statements where pay_run_id = $1`, [runId]);
      expect(stmt.length).toBe(1);
      expect(BigInt(stmt[0]!.net_minor)).toBe(6000n);

      // Balance moved accepted → in-payment (2040) on inclusion.
      const inPay = await h.sql<{ b: string }>('app_system', `select coalesce(sum(balance_minor),0)::text as b from pay.gl_accounts a join pay.gl_account_balances g on g.gl_account_id = a.id where a.code = '2040' and a.practitioner_id = $1`, [pr.practitionerId]);
      expect(BigInt(inPay[0]!.b)).toBe(6000n);

      // Send the run (one attempt per item) then settle it paid; the line reaches 1030 (cash out) and item is paid.
      await h.sql('writer_pay', `update pay.pay_runs set send_not_before_at = now() - interval '1 minute' where id = $1`, [runId]);
      const sent = await h.command(SendPayRun, system('pay.send_pay_run'), { payRunId: runId });
      expect(sent.ok).toBe(true);
      if (!sent.ok) return;
      expect(sent.value.attemptsCreated).toBe(1);

      const attempt = await h.sql<{ id: string }>('app_system', `select a.id from pay.payout_attempts a join pay.pay_run_items i on i.id = a.pay_run_item_id where i.pay_run_id = $1`, [runId]);
      const applied = await h.command(ApplyPayoutResult, system('pay.poll_payouts'), { payoutAttemptId: attempt[0]!.id, to: 'paid', source: 'poll', providerEventRef: 'evt-canary-paid', occurredAt: new Date().toISOString() });
      expect(applied.ok).toBe(true);

      const item = await h.sql<{ status: string }>('app_system', `select status from pay.pay_run_items where pay_run_id = $1`, [runId]);
      expect(item[0]!.status).toBe('paid');
      const settled2040 = await h.sql<{ b: string }>('app_system', `select coalesce(sum(balance_minor),0)::text as b from pay.gl_accounts a join pay.gl_account_balances g on g.gl_account_id = a.id where a.code = '2040' and a.practitioner_id = $1`, [pr.practitionerId]);
      expect(BigInt(settled2040[0]!.b)).toBe(0n);
    });
  });

  test('PAY-I: a credit adjustment accrues a line and records a PAY-ADJ decision (app side)', async () => {
    await withRollback(async (h) => {
      await reference(h);
      const pr = await practitioner(h);
      const preparer = await staff(h, ['finance_preparer']);
      const r = await h.command(CreateAdjustment, preparer.actor, { practitionerId: pr.practitionerId, direction: 'credit', amountMinor: '500', currency: 'GBP', reasonCode: 'remedy_compensation', reasoning: 'Canary make-good for a corrected rate', idempotencyKey: 'canary-adj-1' });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const line = await h.sql<{ amount_minor: string; line_type: string }>('app_system', `select amount_minor::text, line_type from pay.pay_lines where id = $1`, [r.value.lineId]);
      expect(line[0]!.line_type).toBe('adjustment_credit');
      expect(BigInt(line[0]!.amount_minor)).toBe(500n);
    });
  });
});
