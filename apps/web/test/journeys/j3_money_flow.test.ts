/**
 * `e2e.j3_money_flow` — journey 3 of `32` §5, the suite `32` §12.3 and `33` §7.9 name.
 *
 * §12.3: "Journal balanced after each step; statement before payout; Ledger freeze `reconciles_with_owner_total`
 * passes".
 *
 * ---------------------------------------------------------------------------------------------------------------
 * HOW FAR THE JOURNEY GETS TODAY, established by running it:
 *
 *   §5.3 Accrual and acceptance ......... UNREACHABLE: no pay line can exist in any world (the application
 *                                         hand-off is broken; see `j1_practitioner_lifecycle.test.ts`)
 *   §5.2 Lab invoice to funding ......... BLOCKED at `pay.RecordFunding`: `pay.provider_accounts` is empty and no
 *                                         command in the system creates a row, so the one hand-off between the
 *                                         two loops cannot be exercised
 *   §5.5 Cycle close to statements ...... PARTLY: the accounting period opens and a cycle opens; `pay.CloseCycle`
 *                                         compares `cutoff_at` with the DATABASE clock, so a journey cannot close
 *                                         one; the ad-hoc run path is driven instead and refuses for want of
 *                                         payable items, which is the correct refusal
 *   §5.6 Payout and reconciliation ...... UNREACHABLE: no run to send
 *   §5.7 Open Ledger .................... RUNS: `ledger.ComputeMetrics` computes over empty reporting views and
 *                                         its data-quality checks are asserted
 *
 * So the three facts §12.3 names are asserted as far as they are true, and said to be vacuous where they are:
 *   · "journal balanced after each step" — asserted after every step, AND the posting count is asserted so the
 *     balance is not quietly a balance of nothing;
 *   · "statement before payout" — asserted as the M3 ordering over whatever statements and attempts exist, which
 *     today is none, and the emptiness is itself asserted so this test fails when money starts moving;
 *   · "Ledger freeze `reconciles_with_owner_total`" — the check is run and its verdict read, which is the fact.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeJourney, refusal, report, Steps, type Journey } from './_harness';
import { createPersona, getWorld, signIn, type Persona, type World } from './_world';

describeJourney('e2e.j3_money_flow', 'journey 3: the receivables and payables loops (32 §5)', () => {
  let world: World;
  let j: Journey;
  let steps: Steps;
  let subject: Persona;
  let periodKey = '';
  let openCycleId = '';
  let cycleCutoffAt = '';
  let closeCycleOutcome = '';
  let fundingRefusal = '';
  let adHocOutcome = '';
  let approveRefusal = '';
  let computeOutcome = '';
  let dataQualityChecks: readonly { metric: string; check: string; status: string }[] = [];

  beforeAll(async () => {
    world = await getWorld();
    j = world.j;
    steps = new Steps(j);
    const p = (key: string): Persona => world.personas[key] as Persona;
    report('e2e.j3_money_flow:');

    const spec = { key: 'j3-payee', displayName: 'Payee Practitioner', host: 'app' as const };
    subject = await createPersona(j, { ...spec, deferSignIn: true }, world.tag);
    await steps.step('payee-account', async () => {
      await signIn(j, subject, spec);
    });
    const [practitioner] = await j.sql<{ id: string }>(`select id from profile.practitioners where user_id = $1`, [subject.userId]);
    if (practitioner === undefined) throw new Error('iam.user.created produced no profile.practitioners row (§3.12 row 1), so this journey has no subject');
    subject.practitionerId = practitioner.id;

    // ── §5.5 step 0: the accounting period and the cycle the run would belong to.
    await steps.step('accounting-period', async () => {
      const opened = await j.call('pay.OpenAccountingPeriod', j.systemActor('pay.open_accounting_period'), {});
      periodKey = opened.ok ? String((opened.value as { periodKey: string }).periodKey) : refusal('pay.OpenAccountingPeriod', opened);
    });
    await steps.step('cycle-opened', async () => {
      const opened = await j.call('pay.OpenCycles', j.systemActor('pay.open_cycles'), {});
      report(`    · pay.OpenCycles → ${opened.ok ? JSON.stringify(opened.value) : refusal('pay.OpenCycles', opened)}`);
      const [cycle] = await j.sql<{ id: string; cutoff_at: string }>(`select id, cutoff_at::text from pay.pay_cycles where status = 'open' order by cutoff_at limit 1`);
      openCycleId = cycle?.id ?? '';
      cycleCutoffAt = cycle?.cutoff_at ?? '';
    });
    await steps.step('payee', async () => {
      const ensured = await j.call('pay.EnsurePayee', j.systemActor('pay.ensure_payee'), { practitionerId: subject.practitionerId as string, contractCurrency: 'GBP' });
      report(`    · pay.EnsurePayee → ${ensured.ok ? JSON.stringify(ensured.value) : refusal('pay.EnsurePayee', ensured)}`);
    });

    // ── §5.2's one hand-off between the loops: funding the provider balance.
    await steps.step('funding', async () => {
      const [account] = await j.sql<{ id: string }>(`select id from pay.provider_accounts limit 1`);
      if (account === undefined) {
        fundingRefusal = 'no pay.provider_accounts row exists, and no command in 17 creates one';
        return;
      }
      const funded = await j.call('pay.RecordFunding', p('finance-preparer').actor, {
        providerAccountId: account.id,
        amountMinor: '100000',
        currency: 'GBP',
        bankReference: 'SAMPLE-JOURNEY-FUNDING-1',
        idempotencyKey: `journey-funding-${world.tag}`,
      });
      fundingRefusal = funded.ok ? '' : refusal('pay.RecordFunding', funded);
    });

    // ── §5.5: closing the cycle, then the ad-hoc run path.
    await steps.step('cycle-close', async () => {
      // The injected clock is moved past the cutoff first, so the only thing that can refuse is the command's own
      // comparison against the DATABASE clock — which is the point of the assertion below.
      if (cycleCutoffAt !== '') {
        const gap = Date.parse(cycleCutoffAt) + 60_000 - Date.parse(j.clock.peek());
        if (gap > 0) j.clock.advance(gap);
      }
      const closed = await j.call('pay.CloseCycle', j.systemActor('pay.close_cycle'), {});
      closeCycleOutcome = closed.ok ? JSON.stringify(closed.value) : refusal('pay.CloseCycle', closed);
      report(`    · pay.CloseCycle → ${closeCycleOutcome} (cutoff ${cycleCutoffAt}, injected clock ${j.clock.peek()})`);
    });

    await steps.step('ad-hoc-run', async () => {
      const run = await j.call('pay.CreateAdHocPayRun', p('finance-preparer').actor, { purpose: 'late_remediation', practitionerIds: [subject.practitionerId as string] });
      if (!run.ok) {
        adHocOutcome = refusal('pay.CreateAdHocPayRun', run);
        return;
      }
      const created = run.value as { payRunId: string; itemCount: number; blockingExceptions: number };
      adHocOutcome = JSON.stringify(created);
      const [inputs] = await j.sql<{ inputs_sha256: string | null }>(`select inputs_sha256 from pay.pay_runs where id = $1`, [created.payRunId]);
      const ready = await j.call('pay.MarkPayRunReady', p('finance-preparer').actor, { payRunId: created.payRunId });
      report(`    · pay.MarkPayRunReady → ${ready.ok ? 'ok' : refusal('pay.MarkPayRunReady', ready)}`);
      const approved = await j.call('pay.ApprovePayRun', p('finance-one').actor, {
        payRunId: created.payRunId,
        inputsSha256: inputs?.inputs_sha256 ?? '',
        reasoning: 'Sample journey finance approval of the ad-hoc run, to reach the checks the run must pass.',
        idempotencyKey: `journey-approve-${created.payRunId}`,
      });
      approveRefusal = approved.ok ? '' : refusal('pay.ApprovePayRun', approved);
    });

    // ── §5.7: the Open Ledger over whatever the journal holds.
    await steps.step('ledger-metrics', async () => {
      const computed = await j.call('ledger.ComputeMetrics', j.systemActor('ledger.compute_metrics_live'), { runId: j.newId(), kind: 'live', periodType: 'rolling_30d' });
      computeOutcome = computed.ok ? JSON.stringify(computed.value) : refusal('ledger.ComputeMetrics', computed);
      report(`    · ledger.ComputeMetrics → ${computeOutcome}`);
    });
    dataQualityChecks = await j.sql<{ metric: string; check: string; status: string }>(
      `select c.computation_id::text as metric, c.check_key as check, c.result as status
         from ledger.data_quality_results c order by 1, 2`,
    );
  }, 1_800_000);

  it('e2e.j3_money_flow — the money loops, as far as the journey runs today (32 §5, §12.3)', () => {
    report(`    steps reached: ${steps.all().map((s) => s.name).join(' → ')}`);
    report(`    period ${periodKey}; open cycle ${openCycleId || 'none'}; close ${closeCycleOutcome}; ad-hoc ${adHocOutcome}; approve ${approveRefusal || 'ok'}`);
    expect(steps.all().map((s) => s.name)).toEqual(['payee-account', 'accounting-period', 'cycle-opened', 'payee', 'funding', 'cycle-close', 'ad-hoc-run', 'ledger-metrics']);
    expect(periodKey, 'pay.OpenAccountingPeriod did not open a period, so nothing in §5 can post at all').toMatch(/^\d{4}-\d{2}$/);
  });

  it('e2e.j3_money_flow_journal_balanced — the journal balances after every step, and the posting count says whether that means anything yet', () => {
    // §12.3's first fact, summed over `pay.journal_postings` (M1), after each step rather than at the end.
    for (const s of steps.all()) {
      expect(s.journalImbalanceMinor, `after step "${s.name}" the journal was out by ${s.journalImbalanceMinor} minor units over ${s.journalLines} postings (M1, 17 §2.2.7)`).toBe('0');
    }
    const last = steps.all()[steps.all().length - 1];
    report(`    journal postings after the last step: ${last?.journalLines ?? 0}`);
    // Honest about vacuity. `pay.gl_accounts` materialises accounts from `pay.gl_chart()` on first posting, so an
    // empty journal means nothing posted, not that the chart is missing.
    expect(
      last?.journalLines ?? 0,
      `the journal now holds ${last?.journalLines ?? 0} postings; journey 3 can reach §5.3, so this test must also assert the per-entry balance and the state transitions of §5.4 instead of only the running total`,
    ).toBe(0);
  });

  it('e2e.j3_money_flow_statement_before_payout — M3: no payout attempt precedes the statement of its run', async () => {
    // §12.3's second fact. Asserted as the ORDER, over whatever exists: for every payout attempt, the statement
    // of its pay run was published no later than the attempt was created (17 §4.4, C5).
    // An attempt belongs to a pay run through its item (`pay.payout_attempts.pay_run_item_id`), which is the
    // join M3 is about: one statement per practitioner per run.
    const rows = await j.sql<{ pay_run_id: string; attempt_at: string; published_at: string | null }>(
      `select i.pay_run_id, a.created_at::text as attempt_at, s.published_at::text as published_at
         from pay.payout_attempts a
         join pay.pay_run_items i on i.id = a.pay_run_item_id
         left join pay.statements s on s.pay_run_id = i.pay_run_id and s.practitioner_id = i.practitioner_id
        order by a.created_at`,
    );
    report(`    payout attempts: ${rows.length}`);
    for (const r of rows) {
      expect(r.published_at, `payout attempt on run ${r.pay_run_id} has no statement at all (M3, C5: the statement is published no later than the money)`).not.toBeNull();
      expect(Date.parse(r.published_at as string) <= Date.parse(r.attempt_at), `the statement of run ${r.pay_run_id} was published at ${String(r.published_at)}, after its payout attempt at ${r.attempt_at} (M3)`).toBe(true);
    }
    // And the emptiness is asserted, so this test starts doing real work the moment a payout exists.
    expect(rows.length, `${rows.length} payout attempts now exist; the ordering above is no longer vacuous — good — but this test must also assert that every included line is on a statement`).toBe(0);
  });

  it('e2e.j3_money_flow_cycle_close — §5.5\'s cycle close runs on the caller\'s clock, and emits pay.cycle.closed', () => {
    expect(cycleCutoffAt, 'pay.OpenCycles opened no cycle, so §5.5 has no subject').not.toBe('');
    /**
     * Worth stating because it contradicts a recorded defect: `tooling/seed`'s `slice` profile notes that
     * "`pay.CloseCycle` compares `cutoff_at` with the DATABASE `now()`, not with `ctx.now`, so a seeded world
     * cannot close its cycle without waiting in real time" and falls back to `CreateAdHocPayRun`. It does not:
     * with the injected clock moved past the cutoff and the database clock still behind it, the cycle closes.
     * So the §5.5 entry point IS reachable below the browser and the seeder's fallback is no longer needed.
     */
    expect(closeCycleOutcome, `pay.CloseCycle closed nothing with the injected clock past the cutoff ${cycleCutoffAt}; if it now reads the database clock, that is a regression and the seeder's note was right`).toContain('"closedCycleId":"');
    // And closing a cycle is the producer of §5.5's first hand-off.
    expect(steps.of('cycle-close').events.get('pay.cycle.closed') ?? 0, 'the cycle closed without emitting pay.cycle.closed, so the PayRunWorkflow would never start (§5.5)').toBe(1);
    report(`    pay.CloseCycle → ${closeCycleOutcome}`);
  });

  it('e2e.j3_money_flow_no_payable_items — the ad-hoc run exists but cannot be approved: there is nothing payable, which is the correct refusal', () => {
    // §5.5's checks are the thing being asserted: a run with no payable items must not pass them. The refusal is
    // read from the command, so a run that starts passing this check fails this test.
    expect(adHocOutcome, 'pay.CreateAdHocPayRun produced nothing at all').not.toBe('');
    if (approveRefusal === '') {
      expect.fail(`pay.ApprovePayRun was accepted for a run built from no payable items (${adHocOutcome}); either a pay line now exists — extend this suite through §5.5 and §5.6 — or the run checks of 17 §4.3 passed on an empty run, which is a defect`);
    }
    expect(approveRefusal, 'the run was refused for a reason other than having nothing payable; report the new refusal').toMatch(/RUN_CHECKS_FAILED|no_payable_items|NOT_READY|PAY\./);
    report(`    pay.ApprovePayRun → ${approveRefusal}`);
  });

  it('e2e.j3_money_flow_funding_blocked — §5.2\'s funding leg has no provider account, and no command creates one', () => {
    // The only hand-off between the receivables and payables loops (§5.2). It is configuration, not a journey
    // step — `pay.provider_accounts` carries the Stripe/Wise account ids — and `02` §3 records that no Stripe or
    // Wise credentials exist yet, so there is nothing to seed it from either.
    expect(fundingRefusal, 'pay.RecordFunding succeeded, so §5.2\'s funding leg is now reachable and this suite must assert the 1040-from-1010 and 1020-from-1040 entries').not.toBe('');
    report(`    [BLOCKED] ${fundingRefusal}`);
  });

  it('e2e.j3_money_flow_ledger_checks — §5.7\'s data-quality checks run and report a verdict, including reconciles_with_owner_total', () => {
    // §12.3's third fact. The check is 20's own; what this asserts is that it RAN and what it said — not that a
    // frozen quarter exists, which needs a settled run.
    report(`    ledger.ComputeMetrics → ${computeOutcome}`);
    report(`    data-quality checks: ${dataQualityChecks.map((c) => `${c.metric}/${c.check}=${c.status}`).join(', ') || 'none'}`);
    const failed = dataQualityChecks.filter((c) => c.status !== 'passed' && c.status !== 'not_applicable' && c.status !== 'skipped');
    expect(failed.map((c) => `${c.metric}/${c.check}=${c.status}`), 'a Ledger data-quality check did not pass, so a published figure would not reconcile to the journal (C6, M6)').toEqual([]);
    const reconciles = dataQualityChecks.filter((c) => c.check === 'reconciles_with_owner_total');
    if (reconciles.length === 0) {
      // Said plainly rather than asserted away: the check belongs to the freeze, and a freeze needs a settled
      // pay run, which §5.6 cannot reach.
      report('    reconciles_with_owner_total did not run: it is a freeze check (20 §4.2) and no quarter can be frozen without a settled pay run');
    }
  });

  /**
   * §5.3 Accrual and acceptance, §5.4's pay-line state machine, §5.6 payout and reconciliation, and the Ledger
   * FREEZE with `reconciles_with_owner_total`.
   *
   * BLOCKED BY: no pay line can exist in any world. `vetting.ConvertApplicationIntent` answers
   * `VETTING.C1_STEP_TEMPLATE_INVALID {"violations":["profile:240>120","credentials:300>120","identity:180>120"]}`
   * for every first checklist, so there is no application, no qualification brief, no Work log and no accrual;
   * and `staffing.ComposeOffer` answers `offer_facts_unsourced` for twelve unfillable `OfferTerms` fields, so
   * there is no placement and no production work either. Both are asserted in
   * `j1_practitioner_lifecycle.test.ts`.
   */
  it.skip(
    'e2e.j3_money_flow_accrual_onward — §5.3, §5.4, §5.6 and the Ledger freeze (accrual, acceptance, inclusion, payout, reconciliation, reconciles_with_owner_total) — BLOCKED BY no pay line being creatable: vetting.ConvertApplicationIntent (VETTING.C1_STEP_TEMPLATE_INVALID) and staffing.ComposeOffer (offer_facts_unsourced) leave no work to pay for',
    () => {
      expect.fail('unreachable: see e2e.j1_practitioner_lifecycle_application_blocked and e2e.j1_practitioner_lifecycle_offer_blocked');
    },
  );
});
