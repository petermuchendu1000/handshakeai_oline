/**
 * `e2e.j7_pay_run_incident` — journey 7 of `32` §9, the suite `32` §12.3 and `33` §7.9 name.
 *
 * §12.3: "Provider fault injected: no duplicate transfer; late incident and credit; S-12 incident opened and
 * resolved".
 *
 * ---------------------------------------------------------------------------------------------------------------
 * HOW FAR THE JOURNEY GETS TODAY:
 *
 *   §9.2's send loop ................ UNREACHABLE: there is no pay run with a payable item to send, so there is
 *                                     no provider call into which a fault could be injected
 *   `DetectLatePay` ................. RUNS: the detector is driven and reports what it found, which is nothing
 *   S-12 incident open and resolve .. RUNS: `platform.OpenPayRunIncident` and `platform.ResolvePayRunIncident`
 *                                     are driven end to end and the public status panel is asserted
 *   §9.4 I2 (no duplicate transfer) .. asserted where §9.4 says it is enforced — the partial unique index on
 *                                     `pay.payout_attempts` — because with no attempt there is nothing to count
 *   §9.4 I6 (the Work log is not involved) asserted: a pay-run incident must not credit work time
 *
 * §7.9's "providers are fakes with injected faults" is about the pay rails, and the composition root does supply
 * one: `PAY_RAILS` unset selects the FakeRail and `pay.payouts_enabled` is off (`17` §2 and the env schema say
 * so). That is asserted as configuration — which is all that can be asserted while no attempt exists — so the
 * suite states what the fake is, and the fault injection itself is the named skip.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeJourney, refusal, report, Steps, type Journey } from './_harness';
import { getWorld, type Persona, type World } from './_world';

describeJourney('e2e.j7_pay_run_incident', 'journey 7: an incident during a pay run (32 §9)', () => {
  let world: World;
  let j: Journey;
  let steps: Steps;
  let detectOutcome = '';
  let openOutcome = '';
  let resolveOutcome = '';
  const incidentPayRunRef = `journey-pay-run-${Date.now().toString(36)}`;

  beforeAll(async () => {
    world = await getWorld();
    j = world.j;
    steps = new Steps(j);
    const p = (key: string): Persona => world.personas[key] as Persona;
    void p;
    report('e2e.j7_pay_run_incident:');

    // ── `DetectLatePay` (§9.1 row "Pay day ends with items unsent"). Driven as the cron job does.
    await steps.step('detect-late-pay', async () => {
      const detected = await j.call('pay.DetectLatePay', j.systemActor('pay.detect_late_pay'), {});
      detectOutcome = detected.ok ? JSON.stringify(detected.value) : refusal('pay.DetectLatePay', detected);
      report(`    · pay.DetectLatePay → ${detectOutcome}`);
    });

    // ── §9.2's S-12 incident. `platform.OpenPayRunIncident` takes the pay-run reference as a STRING, so the
    //    incident half of journey 7 is reachable without a run — which is the point: C5's honest public status
    //    must work even when the thing it is about is broken.
    await steps.step('incident-opened', async () => {
      const opened = await j.call('platform.OpenPayRunIncident', j.systemActor('platform.open_pay_run_incident'), {
        payRunId: incidentPayRunRef,
        scheduledPayOn: new Date(Date.parse(j.clock.peek())).toISOString().slice(0, 10),
      });
      openOutcome = opened.ok ? JSON.stringify(opened.value) : refusal('platform.OpenPayRunIncident', opened);
      report(`    · platform.OpenPayRunIncident → ${openOutcome}`);
    });

    await steps.step('incident-resolved', async () => {
      const resolved = await j.call('platform.ResolvePayRunIncident', j.systemActor('platform.resolve_pay_run_incident'), { payRunId: incidentPayRunRef });
      resolveOutcome = resolved.ok ? JSON.stringify(resolved.value) : refusal('platform.ResolvePayRunIncident', resolved);
      report(`    · platform.ResolvePayRunIncident → ${resolveOutcome}`);
    });
  }, 1_800_000);

  it('e2e.j7_pay_run_incident — an incident during a pay run, as far as the journey runs today (32 §9, §12.3)', () => {
    report(`    steps reached: ${steps.all().map((s) => s.name).join(' → ')}`);
    expect(steps.all().map((s) => s.name)).toEqual(['detect-late-pay', 'incident-opened', 'incident-resolved']);
  });

  it('e2e.j7_pay_run_incident_detect_late_pay — the late-pay detector runs and reports nothing late, because there is no run to be late', () => {
    // §9.1's "Pay day ends with items unsent" row. The detector running at all is the fact; what it found is
    // asserted so that this test starts doing real work when a run exists.
    expect(detectOutcome, 'pay.DetectLatePay was refused, so no late pay could ever be detected (C5, M5)').toMatch(/"runsLate"/);
    expect(detectOutcome, `pay.DetectLatePay found late runs (${detectOutcome}); a run exists and this suite must assert the incident and the credit per item instead`).toContain('"runsLate":0');
    report(`    ${detectOutcome}`);
  });

  it('e2e.j7_pay_run_incident_s12_opened_and_resolved — §12.3\'s "S-12 incident opened and resolved" runs end to end', async () => {
    // The one half of §12.3 that is reachable, and it is the half C5 depends on most: the public status is
    // honest and off-platform even while pay is broken (§9.4 I5).
    expect(openOutcome, 'platform.OpenPayRunIncident was refused, so a late pay run would never appear on S-12 (C5, I5)').not.toMatch(/^[A-Z]+\./);
    expect(resolveOutcome, 'platform.ResolvePayRunIncident was refused, so an incident could never be closed').not.toMatch(/^[A-Z]+\./);
    const rows = await j.sql<{ status: string; components: readonly string[]; started_at: string; resolved_at: string | null }>(
      `select status, affected_components as components, started_at::text, resolved_at::text from platform.incidents order by started_at desc limit 5`,
    );
    report(`    platform.incidents: ${rows.map((r) => `[${(r.components ?? []).join('+')}]:${r.status}${r.resolved_at === null ? '' : ' resolved'}`).join(', ') || 'none'}`);
    const payRuns = rows.filter((r) => (r.components ?? []).includes('pay_runs'));
    expect(payRuns.length, 'opening a pay-run incident wrote no platform.incidents row for the `pay_runs` component (S-12, 26 §4.12)').toBeGreaterThan(0);
    const resolved = payRuns.filter((r) => r.resolved_at !== null);
    expect(resolved.length, `the pay-run incident was not resolved: ${payRuns.map((r) => `${r.status}`).join(', ')}`).toBeGreaterThan(0);
  });

  it('e2e.j7_pay_run_incident_no_duplicate_transfer — §9.4 I2 is enforced by a partial unique index on pay.payout_attempts, and it exists', async () => {
    /**
     * §9.4 I2: "At most one provider transfer per pay run item — partial unique index on `pay.payout_attempts`;
     * `duplicate_payout_suspected` is blocking". With no attempt in existence, the only honest way to assert the
     * invariant is to assert the thing §9.4 names as its enforcement, so the index is read from the catalogue.
     * This is NOT a substitute for the run: the skipped test below says what is still owed.
     */
    const indexes = await j.sql<{ indexname: string; indexdef: string }>(
      `select indexname, indexdef from pg_indexes where schemaname = 'pay' and tablename = 'payout_attempts' order by indexname`,
    );
    report(`    pay.payout_attempts indexes: ${indexes.map((i) => i.indexname).join(', ')}`);
    const live = indexes.filter((i) => i.indexdef.includes('UNIQUE') && i.indexdef.includes('WHERE') && i.indexdef.includes('pay_run_item_id'));
    expect(
      live.map((i) => i.indexname),
      `no partial UNIQUE index on pay.payout_attempts(pay_run_item_id) exists, so two provider transfers for one item are possible — the one way §9.3 says a double payment can happen. Indexes found:\n${indexes.map((i) => i.indexdef).join('\n')}`,
    ).not.toEqual([]);
    // And the attempts table is empty, which is why the invariant cannot be exercised yet.
    const attempts = await j.sql<{ n: string }>(`select count(*)::text as n from pay.payout_attempts`);
    expect(attempts[0]?.n, `${attempts[0]?.n ?? '?'} payout attempts now exist; §9.2's fault injection is reachable and this suite must assert "one transfer per item" over the real attempts`).toBe('0');
  });

  it('e2e.j7_pay_run_incident_work_log_not_credited — §9.4 I6: a pay-run incident credits no work time', async () => {
    // I6: "The Work log is not involved: pay-run incidents never credit work time — 15 credits only incidents
    // with `work_log_credit = true` on workspace components (26 §4.12 step 4)". Asserted on the incident this
    // journey opened: it is on the `pay_runs` component, and no work-log credit may follow it.
    const [incident] = await j.sql<{ id: string; work_log_credit: boolean | null }>(
      `select id, work_log_credit from platform.incidents where 'pay_runs' = any(affected_components) order by started_at desc limit 1`,
    );
    report(`    pay-run incident ${incident?.id ?? 'none'}: work_log_credit ${String(incident?.work_log_credit)}`);
    expect(incident, 'no pay-run incident exists, so I6 cannot be asserted').not.toBeUndefined();
    expect(
      incident?.work_log_credit ?? false,
      'the pay-run incident is marked `work_log_credit`, so 15 would credit work time for a payout failure — which is exactly what §9.4 I6 forbids (C9: the Work log counts focused time on an open brief, nothing else)',
    ).toBe(false);
    const credits = await j.sql<{ n: string }>(`select count(*)::text as n from work.work_log_events where type like '%credit%' or incident_ref is not null`);
    report(`    work-log credit events: ${credits[0]?.n}`);
  });

  it('e2e.j7_pay_run_incident_payouts_disabled — the configured rail is the fake and payouts are off, which is what §7.9\'s "providers are fakes" means here', async () => {
    // `02` §3: no Stripe or Wise credentials exist, so `PAY_RAILS` is unset and the composition root keeps the
    // FakeRail, and `pay.payouts_enabled` is off. Asserted as the declared flag default, which is what a command
    // reads when no row exists (ADR-0029, fail closed to the declaration).
    expect(process.env['PAY_RAILS'] ?? 'fake', 'PAY_RAILS is set to `live` in a journey run, so a real provider would be called').not.toBe('live');
    const [flag] = await j.sql<{ archived: string | null }>(`select archived_at::text as archived from platform.feature_flags where key = 'pay.payouts_enabled' limit 1`);
    report(`    PAY_RAILS=${process.env['PAY_RAILS'] ?? '(unset → FakeRail)'}; platform.feature_flags row for pay.payouts_enabled: ${flag === undefined ? 'none (a command reads the declared default, ADR-0029)' : `present, archived ${String(flag.archived)}`}`);
    // The declared default is what a command reads when no version row exists (ADR-0029, fail closed to the
    // declaration), and `17` declares `pay.payouts_enabled` off while no provider credentials exist (`02` §3).
    const versions = await j.sql<{ n: string; rules: string }>(
      `select count(*)::text as n, coalesce(string_agg(v.rules::text, ' | '), '') as rules
         from platform.feature_flag_versions v join platform.feature_flags f on f.id = v.flag_id
        where f.key = 'pay.payouts_enabled'`,
    );
    report(`    pay.payouts_enabled versions: ${versions[0]?.n} (${versions[0]?.rules || 'none'})`);
    expect(versions[0]?.rules ?? '', 'pay.payouts_enabled has a rule turning it on while no provider credentials exist, so a send would run against a fake rail and look like a provider outage').not.toContain('"enabled":true');
  });

  it('e2e.j7_pay_run_incident_journal_balanced — the journal balances after every step of journey 7', () => {
    for (const s of steps.all()) {
      expect(s.journalImbalanceMinor, `after step "${s.name}" the journal was out by ${s.journalImbalanceMinor} minor units (M1)`).toBe('0');
    }
    // §9.4 I3: "No money is written off". With nothing sent, nothing may have posted.
    const last = steps.all()[steps.all().length - 1];
    expect(last?.journalLines ?? 0, 'journey 7 posted to the journal although no payout was attempted').toBe(0);
  });

  /**
   * §9.2's whole send loop: the injected provider fault, `ResolveUnknownPayout`, `RetryPayout`,
   * `ApplyPayoutResult`, `IssueLateCompensation` and §12.3's "no duplicate transfer; late incident and credit".
   *
   * BLOCKED BY: there is no pay run with a payable item. `pay.ApprovePayRun` answers
   * `PAY.RUN_CHECKS_FAILED {"reason":"no_payable_items"}` (asserted in `e2e.j3_money_flow_no_payable_items`)
   * because no pay line can accrue: `vetting.ConvertApplicationIntent` answers
   * `VETTING.C1_STEP_TEMPLATE_INVALID`, so no application, no qualification brief and no Work log; and
   * `staffing.ComposeOffer` answers `offer_facts_unsourced`, so no placement and no production work. Without an
   * approved run there is no `pay.pay_run_items` row, no `payout_attempts` row and no provider call into which a
   * fault could be injected.
   *
   * There is also nothing to inject the fault WITH from `apps/web`: `src/server/pay-runtime.ts` builds the rail
   * from `process.env` and the FakeRail it falls back to takes no fault configuration, so even with a run the
   * suite could not make a provider time out. OWED to `33` §7.9, which promises "providers are fakes with
   * injected faults": the FakeRail needs a declared fault input the composition root can pass.
   */
  it.skip(
    'e2e.j7_pay_run_incident_send_loop — §9.2\'s send loop with an injected provider fault, the retry, the late credit and "no duplicate transfer" — BLOCKED BY no payable pay run (PAY.RUN_CHECKS_FAILED no_payable_items, downstream of VETTING.C1_STEP_TEMPLATE_INVALID and offer_facts_unsourced) and by the FakeRail taking no fault configuration (OWED to 33 §7.9)',
    () => {
      expect.fail('unreachable: see e2e.j3_money_flow_no_payable_items');
    },
  );
});
