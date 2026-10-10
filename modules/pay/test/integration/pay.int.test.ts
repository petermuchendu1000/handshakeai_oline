/**
 * Module 17 commands and queries against real Postgres (L5, 33 §7.6). Every test runs in one rolled-back transaction.
 * Covers the money path (accrual → acceptance → cycle close → run preparation → two-person approval with statement
 * publication → payout settlement) and corrections by adjustment. Run with `pnpm --filter @pantheons/pay test:int`.
 */
import { ListDisputesAndHolds } from '@pantheons/contracts/pay';
import { afterAll, describe, expect, test } from 'vitest';
import { AccrueWorkTime } from '../../src/commands/accrue-work-time';
import { ApplyPayoutResult } from '../../src/commands/apply-payout-result';
import { ApprovePayRun } from '../../src/commands/approve-pay-run';
import { CreateAdjustment } from '../../src/commands/create-adjustment';
import { MarkPayRunReady } from '../../src/commands/mark-pay-run-ready';
import { OpenPayDispute } from '../../src/commands/open-pay-dispute';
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

      // A ready payout method and a valid tax profile, so the run item is proposed (not excluded for setup).
      await h.sql('writer_pay', `insert into pay.payout_methods (practitioner_id, pay_rail_id, provider_account_id, provider_payee_ref, payout_currency, status, priority, changed_at, eligible_from_at)
        values ($1, $2, $3, 'acct_canary_payee', 'GBP', 'ready', 1, now() - interval '3 days', now() - interval '2 days')`, [pr.practitionerId, ref.payRailId, ref.providerAccountId]);
      await h.sql('writer_pay', `insert into pay.tax_profiles (practitioner_id, form_type, collected_via, status) values ($1, 'none_required', 'in_app', 'valid')`, [pr.practitionerId]);

      // The line is accepted on submission (policy on_submission): balance sits in 2020 (accepted).
      const accepted = await h.sql<{ b: string }>('app_system', `select coalesce(sum(balance_minor),0)::text as b from pay.gl_accounts a join pay.gl_account_balances g on g.gl_account_id = a.id where a.code = '2020' and a.practitioner_id = $1`, [pr.practitionerId]);
      expect(BigInt(accepted[0]!.b)).toBe(6000n);

      // Close the open cycle so the line is payable in a run for that cycle (CloseCycle's scheduling is covered by
      // pgTAP; here we close directly to keep the test independent of the anchor date).
      await h.sql('writer_pay', `update pay.pay_cycles set status = 'closed', closed_at = now() where id = $1`, [ref.cycleId]);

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

      // Fund the provider float so the payout cash entry (1030←1020) does not overdraw 1020 (RecordFunding covers
      // 1040←1010 in production; here we land it straight onto 1020 from the entity bank, which may go negative).
      await h.sql('writer_pay', `select pay.post_journal_entry(
        jsonb_build_object('entryType','funding','effectiveAt','','correctsPeriodKey','','sourceType','provider_report_line','sourceId',$1::text,'decisionRecordId','','idempotencyKey','canary-fund-1','descriptionCode','pay.funding.landed'),
        jsonb_build_array(
          jsonb_build_object('account',jsonb_build_object('code','1020','currency','GBP','providerAccountId',$2::text),'direction','debit','amountMinor','6000','currency','GBP'),
          jsonb_build_object('account',jsonb_build_object('code','1010','currency','GBP','contractingEntityId',$3::text),'direction','credit','amountMinor','6000','currency','GBP')))`,
        [ref.providerAccountId, ref.providerAccountId, ref.contractingEntityId]);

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
      const approver = await staff(h, ['finance_approver']);
      const r = await h.command(CreateAdjustment, preparer.actor, { practitionerId: pr.practitionerId, direction: 'credit', amountMinor: '500', currency: 'GBP', reasonCode: 'remedy_compensation', reasoning: 'Canary make-good for a corrected rate', secondApproverUserId: approver.userId, idempotencyKey: 'canary-adj-1' });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const line = await h.sql<{ amount_minor: string; line_type: string }>('app_system', `select amount_minor::text, line_type from pay.pay_lines where id = $1`, [r.value.lineId]);
      expect(line[0]!.line_type).toBe('adjustment_credit');
      expect(BigInt(line[0]!.amount_minor)).toBe(500n);
    });
  });
});

describe('A-19 pay queries and holds', () => {
  // Regression: the holds filter was built with a tagged template, so Postgres received `from pay.holds $1` and the
  // page 500'd on both tabs. Both `status` branches are covered so the clause can never be bound as a parameter again.
  for (const status of ['open', 'all'] as const) {
    test(`pay.ListDisputesAndHolds runs with status=${status} and returns the open hold`, async () => {
      await withRollback(async (h) => {
        await reference(h);
        const pr = await practitioner(h);
        const reader = await staff(h, ['finance_preparer']);

        // One active hold and one resolved hold, so `open` filters and `all` does not.
        const hold = async (reason: string, basis: string, amount: number) => {
          const rows = await h.sql<{ id: string }>('writer_pay', `insert into pay.holds (practitioner_id, reason_code, basis_type, basis_id, proposed_by, proposed_dr_id, held_amount_minor, currency)
            values ($1, $2, $3, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), $4, 'GBP') returning id`, [pr.practitionerId, reason, basis, amount]);
          const id = (rows[0] as { id: string }).id;
          // A hold starts proposed and is activated by a second person (17 §3.3); the guard enforces the walk.
          await h.sql('writer_pay', `update pay.holds set status = 'active', approved_by = gen_random_uuid(), approved_dr_id = gen_random_uuid(), activated_at = now(), hold_sla_clock_id = gen_random_uuid() where id = $1`, [id]);
          return id;
        };
        await hold('PAY-HOLD/unnotified', 'account_review', 2500);
        const released = await hold('PAY-HOLD/staff_release', 'ts_case', 1000);
        await h.sql('writer_pay', `update pay.holds set status = 'resolved', resolution = 'released_in_full', resolved_at = now(), resolved_dr_id = gen_random_uuid() where id = $1`, [released]);

        const r = await h.query(ListDisputesAndHolds, reader.actor, { tab: 'holds', status });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const statuses = r.value.holds.map((x) => x.status).sort();
        if (status === 'open') expect(statuses).toEqual(['active']);
        else expect(statuses).toEqual(['active', 'resolved']);
        expect(r.value.counts.activeHolds).toBe(1);
      });
    });
  }
});

describe('pay.dispute.opened: the published decision deadline (C5)', () => {
  test('decide_by_on is null while the C5 dispute-decision SLA is unseeded, never today', async () => {
    await withRollback(async (h) => {
      const ref = await reference(h);
      const pr = await practitioner(h);
      const accr = await h.command(AccrueWorkTime, system('pay.on_work_session_closed'), {
        workSessionId: crypto.randomUUID(), practitionerId: pr.practitionerId, subjectType: 'training_module', subjectId: crypto.randomUUID(),
        paySubject: 'qualification', creditedSeconds: 3600, closedAt: new Date().toISOString(),
      });
      expect(accr.ok).toBe(true);
      if (!accr.ok) return;
      void ref;
      const opened = await h.command(OpenPayDispute, pr.actor, {
        lineIds: accr.value.lineIds, category: 'rate_wrong', description: 'The rate on this line does not match the card I accepted.',
      });
      expect(opened.ok).toBe(true);
      if (!opened.ok) return;
      // The parameter is not seeded, so there is no honest deadline to publish yet.
      expect(opened.value.decideByOn).toBeNull();
      const events = await h.sql<{ payload: Record<string, unknown> }>('app_system', `select payload from platform.outbox_events where type = 'pay.dispute.opened' order by recorded_at desc`);
      expect(events[0]?.payload['decide_by_on']).toBeNull();
      const stored = await h.sql<{ decide_by_on: Date | null }>('app_system', 'select decide_by_on from pay.pay_disputes where id = $1', [opened.value.disputeId]);
      expect(stored[0]?.decide_by_on).toBeNull();
    });
  });
});
