/**
 * `e2e.j5_wind_down` — journey 5 of `32` §7, the suite `32` §12.3 and `33` §7.9 name.
 *
 * §12.3: "Notice blocked when `CalculateWindDown` fails; accrued amount ≥ promised; placement ended; Record entry
 * final".
 *
 * ---------------------------------------------------------------------------------------------------------------
 * HOW FAR THE JOURNEY GETS TODAY:
 *
 *   §7.1 What can start a wind-down .... PARTLY: `labs.AdvanceProjectPhase` to `winding_down` is driven, which is
 *                                        trigger T1, and the A-10 prompt hand-off is asserted
 *   §7.2 Issue, accrue, end, pay ....... BLOCKED at `staffing.PrepareEndingNotices`: there is no placement to
 *                                        give notice to, because `staffing.ComposeOffer` cannot compose an offer
 *                                        (see `j1_practitioner_lifecycle.test.ts`)
 *   §7.3 Amend, withdraw, extend ....... UNREACHABLE: no notice
 *   §7.4 Placement and notice states ... UNREACHABLE: no placement
 *
 * ONE THING §12.3 ASKS FOR THAT IS ALREADY TRUE, and asserted: `pay.CalculateWindDown` in PROJECTION mode is
 * what `labs.DraftSowVersion` calls for the C2 "ending early" estimate, and `labs.SendSow` is blocked without it
 * (`13` §4.3 item 1). The world's SOW carries that estimate, so the "notice blocked when `CalculateWindDown`
 * fails" rule is asserted at the one place it is already enforced — the SOW — rather than claimed for the notice
 * path that cannot run.
 */
import { beforeAll, expect, it } from 'vitest';
import * as labs from '@pantheons/labs';
import { describeJourney, refusal, report, Steps, type Journey } from './_harness';
import { getWorld, type Persona, type World } from './_world';

describeJourney('e2e.j5_wind_down', 'journey 5: ending an engagement with notice and wind-down pay (32 §7)', () => {
  let world: World;
  let j: Journey;
  let steps: Steps;
  let windDownEstimateMinor: string | null = null;
  let practitionerNoticeDays = 0;
  let phaseOutcome = '';
  let prepareRefusal = '';
  let placementCount = 0;

  beforeAll(async () => {
    world = await getWorld();
    j = world.j;
    steps = new Steps(j);
    const p = (key: string): Persona => world.personas[key] as Persona;
    report('e2e.j5_wind_down:');

    // The C2 estimate `pay.CalculateWindDown(projection)` produced for the signed SOW, and the notice period it
    // promises. Both are read from the SOW version the world signed, which is the record the lab agreed to.
    const [sow] = await j.sql<{ wind_down_estimate_minor: string | null; practitioner_notice_days: number | null }>(
      `select wind_down_estimate_minor, practitioner_notice_days from labs.sow_versions where id = $1`,
      [world.sowVersionId],
    );
    windDownEstimateMinor = sow?.wind_down_estimate_minor ?? null;
    practitionerNoticeDays = Number(sow?.practitioner_notice_days ?? 0);

    placementCount = Number((await j.sql<{ n: string }>(`select count(*)::text as n from staffing.placements`))[0]?.n ?? '0');

    // ── §7.1 trigger T1: the delivery lead moves the project to `winding_down`, which is what prompts A-10.
    await steps.step('phase-winding-down', async () => {
      const advanced = await j.command(labs.AdvanceProjectPhase, p('supply-ops').actor, {
        projectId: world.projectId,
        toPhase: 'winding_down',
        // `ENG-END/*` is not a current reason code in `standing.reason_codes` — the taxonomy the migrations
        // publish has no ENG-END family at all, so every code is refused STANDING.REASON_CODE_NOT_CURRENT. The
        // phase change takes a nullable reason code, so the trigger itself is still driven, and the gap is
        // asserted in `e2e.j5_wind_down_eng_end_reason_codes`.
        reasonCode: null,
        reasoning: null,
      });
      phaseOutcome = advanced.ok ? JSON.stringify(advanced.value) : refusal('labs.AdvanceProjectPhase', advanced);
      report(`    · labs.AdvanceProjectPhase(winding_down) → ${phaseOutcome}`);
    });

    // ── §7.2 step 1: prepare the ending notices. There is no placement, so this must refuse — and the refusal is
    //    the fact, because §7.2's whole design is "fail closed, a notice is never sent with a wrong number".
    await steps.step('prepare-notices', async () => {
      const [staff] = await j.sql<{ id: string }>(`select id from iam.staff_members where user_id = $1`, [p('supply-ops').userId]);
      const result = await j.call('staffing.PrepareEndingNotices', p('supply-ops').actor, {
        projectId: world.projectId,
        engagementId: world.engagementId,
        scope: 'project',
        reasonCode: 'ENG-END/client_scope_reduced',
        reasoning: 'Sample journey preparation of the ending notices for every placement on the sample project.',
        endOn: new Date(Date.parse(j.clock.peek()) + 30 * 86_400_000).toISOString().slice(0, 10),
        contactStaffId: staff?.id ?? j.newId(),
        templateVersionId: j.newId(),
      });
      if (result.ok) {
        const out = result.value as { batchId: string | null; rows: readonly { placementId: string; endingNoticeId: string | null; windDownMinor: string | null; errorCode: string | null }[] };
        prepareRefusal = out.rows.length === 0 ? 'accepted with no rows: there is no placement on the project to give notice to' : '';
        report(`    · staffing.PrepareEndingNotices → batch ${String(out.batchId)}, ${out.rows.length} rows: ${out.rows.map((r) => `${r.placementId.slice(0, 8)}:${r.windDownMinor ?? 'null'}${r.errorCode === null ? '' : `/${r.errorCode}`}`).join(', ')}`);
        return;
      }
      prepareRefusal = refusal('staffing.PrepareEndingNotices', result);
      report(`    · staffing.PrepareEndingNotices → ${prepareRefusal}`);
    });
  }, 1_800_000);

  it('e2e.j5_wind_down — ending an engagement, as far as the journey runs today (32 §7, §12.3)', () => {
    report(`    steps reached: ${steps.all().map((s) => s.name).join(' → ')}`);
    report(`    placements in the world: ${placementCount}; SOW wind-down estimate ${String(windDownEstimateMinor)}; practitioner notice ${practitionerNoticeDays} days`);
    expect(steps.all().map((s) => s.name)).toEqual(['phase-winding-down', 'prepare-notices']);
  });

  it('e2e.j5_wind_down_calculation_gates_the_promise — the signed SOW carries a C2 wind-down estimate, which is the one place CalculateWindDown already gates a promise', () => {
    /**
     * §12.3's "notice blocked when `CalculateWindDown` fails" is about `staffing.IssueEndingNotices`, which cannot
     * run without a placement. The SAME rule is already enforced one step earlier and IS reachable:
     * `labs.DraftSowVersion` calls `pay.CalculateWindDown` in projection mode and `labs.SendSow` is blocked when
     * the estimate is null (`13` §4.3 item 1, `35` R-103). The world's SOW was sent and signed, so the estimate
     * exists — asserted here, because if it were null the SOW could not have been sent and the whole world would
     * not exist.
     */
    expect(windDownEstimateMinor, 'the signed SOW carries no C2 wind-down estimate, so labs.SendSow should have been blocked and this world should not exist (13 §4.3 item 1)').not.toBeNull();
    expect(Number(windDownEstimateMinor), 'the SOW\'s C2 wind-down estimate is not a number of minor units').toBeGreaterThanOrEqual(0);
    // C2's own number: the notice period the lab agreed to for practitioners, which is what a shortfall is
    // measured against.
    expect(practitionerNoticeDays, 'the SOW promises no practitioner notice period, so a wind-down shortfall cannot be measured (C2)').toBeGreaterThan(0);
    report(`    the SOW's C2 estimate is ${String(windDownEstimateMinor)} minor units against ${practitionerNoticeDays} days of notice`);
  });

  it('e2e.j5_wind_down_eng_end_reason_codes — every ENG-END reason code 14 accepts is missing from the published Standing taxonomy, so no ending can carry a reason (C4)', async () => {
    /**
     * DEFECT. `staffing.ENDING_REASON_CODES` names six `ENG-END/*` codes and `labs.AdvanceProjectPhase` takes one,
     * but `standing.reason_codes` has NO published `ENG-END` code at all: the migrations' taxonomy does not
     * include the family. Any ending that names its reason — which C4 requires of every ending — is refused
     * `STANDING.REASON_CODE_NOT_CURRENT`, and a `consequential` command in 14 cannot write its Decision Record.
     *
     * Consequence: §7.1's triggers can only move a phase with a NULL reason code, and §7.2's
     * `PrepareEndingNotices`/`IssueEndingNotices` cannot record the reason the practitioner is owed. OWED: the
     * ENG-END family in the published reason-code taxonomy (`tooling/arch`'s decision-action backlog records the
     * same gap for the `ENG-END/*` decision ACTIONS).
     */
    const published = await j.sql<{ code: string }>(
      `select r.code from standing.reason_codes r join standing.reason_code_versions v on v.id = r.reason_code_version_id
        where v.status = 'published' and r.code like 'ENG-END/%' order by 1`,
    );
    report(`    published ENG-END reason codes: ${published.map((r) => r.code).join(', ') || 'none'}`);
    expect(
      published.map((r) => r.code),
      'ENG-END reason codes are now published; delete this test and give the phase change and the notice batch their real reason codes',
    ).toEqual([]);
  });

  it('e2e.j5_wind_down_phase_prompts_a10 — moving the project to winding_down emits labs.project.phase_changed and 14 picks it up (§7.1 T1)', () => {
    if (!phaseOutcome.includes('"toPhase":"winding_down"')) {
      /**
       * §7.1's trigger T1 cannot be pulled at all, and the two halves of the reason are both asserted:
       * `labs.AdvanceProjectPhase(winding_down)` refuses `LABS.PHASE_GUARD_FAILED {"missing":"reason"}` without a
       * reason code, and WITH one it refuses `STANDING.REASON_CODE_NOT_CURRENT` because no `ENG-END/*` code is
       * published (`e2e.j5_wind_down_eng_end_reason_codes`). So a project can never be moved to `winding_down`,
       * and §7.1's T1 → A-10 prompt → `PrepareEndingNotices` chain has no entry point.
       */
      expect(phaseOutcome, 'the phase change was refused for a reason other than the missing reason code; report the new refusal').toContain('LABS.PHASE_GUARD_FAILED');
      expect(phaseOutcome).toContain('"missing":"reason"');
      report(`    [BLOCKED] §7.1 T1: ${phaseOutcome} with a null reason code, and STANDING.REASON_CODE_NOT_CURRENT with any ENG-END code`);
      return;
    }
    const events = steps.of('phase-winding-down').events;
    expect(events.get('labs.project.phase_changed') ?? 0, 'the phase change emitted no labs.project.phase_changed, so §4.11 row 8\'s wind-down prompt never fires').toBe(1);
    const receipts = steps.of('phase-winding-down').receipts;
    const consumers = [...receipts.keys()].filter((k) => k.endsWith('|labs.project.phase_changed')).map((k) => k.split('|')[0] ?? '');
    report(`    labs.project.phase_changed consumers: ${consumers.join(', ') || 'none'}`);
    // §4.11 row 8 names 14 (wind-down prompt), 21 (schedule) and 16 (pilot). 14's is the one §7.1 depends on.
    expect(consumers.some((c) => c.startsWith('staffing.')), `no staffing. consumer wrote a receipt for labs.project.phase_changed, so the A-10 wind-down prompt of §7.1 never fires (consumers: ${consumers.join(', ')})`).toBe(true);
    expect(steps.of('phase-winding-down').relayFailures, `consumers that dead-lettered on the phase change:\n${steps.of('phase-winding-down').relayFailures.join('\n')}`).toEqual([]);
  });

  it('e2e.j5_wind_down_no_placement_no_notice — with no placement, no ending notice can be prepared, and nothing was written (§7.2 fails closed)', async () => {
    // §7.2's design is to fail closed: "If `CalculateWindDown` fails at issue time the notice is `blocked`,
    // nothing is sent". The same must hold a step earlier: with nothing to give notice to, nothing is written.
    expect(placementCount, `staffing.placements now holds ${placementCount} rows; journey 5 is reachable and this suite must drive §7.2 end to end instead`).toBe(0);
    expect(prepareRefusal, 'staffing.PrepareEndingNotices produced ending notices with no placement behind them').not.toBe('');
    const notices = await j.sql<{ n: string }>(`select count(*)::text as n from staffing.ending_notices`);
    expect(notices[0]?.n, 'an ending notice row exists although no placement does, which is exactly the "notice sent with a wrong or missing number" that §7.2 note 1 forbids').toBe('0');
    report(`    ${prepareRefusal}; staffing.ending_notices rows: ${notices[0]?.n}`);
  });

  it('e2e.j5_wind_down_no_wind_down_pay_line — no wind_down pay line exists, so §7.2\'s "accrued ≥ promised" has nothing to compare', async () => {
    // §12.3's "accrued amount ≥ promised" is `AccrueWindDown` recomputing and taking the higher of the two
    // (`17` §4.10 step 2). Asserted as the absence, with the direction that makes this test start working.
    const lines = await j.sql<{ n: string }>(`select count(*)::text as n from pay.pay_lines where line_type = 'wind_down'`);
    expect(lines[0]?.n, `a wind_down pay line now exists; §12.3's "accrued amount ≥ promised" is assertable and this test must compare pay.pay_lines.amount_minor with the notice's promised amount`).toBe('0');
  });

  it('e2e.j5_wind_down_journal_balanced — the journal balances after every step of journey 5', () => {
    for (const s of steps.all()) {
      expect(s.journalImbalanceMinor, `after step "${s.name}" the journal was out by ${s.journalImbalanceMinor} minor units (M1)`).toBe('0');
    }
  });

  /**
   * §7.2 from `IssueEndingNotices` on, §7.3's amendments, §7.4's placement states, and §12.3's "placement ended;
   * Record entry final".
   *
   * BLOCKED BY: there is no placement. `staffing.ComposeOffer` answers
   * `STAFFING.DEPENDENCY_UNAVAILABLE {"cause":"offer_facts_unsourced"}` over twelve `14` §4.7 `OfferTerms` fields
   * no command can fill (asserted in `e2e.j1_practitioner_lifecycle_offer_blocked`), and nothing else in the
   * system creates one — `staffing.StartPlacement` takes an `offerId`. Without a placement there is nothing to
   * give notice to, nothing to accrue wind-down pay for, nothing to end and no Record entry to finalise.
   *
   * A second blocker sits behind it: `staffing.PrepareEndingNotices` also requires a `templateVersionId`, and
   * `comms.template_versions` is EMPTY after the release sync (the same gap `j4_good_standing.test.ts` records),
   * so even with a placement the batch could not be prepared. OWED by 22.
   */
  it.skip(
    'e2e.j5_wind_down_notice_onward — §7.2 from IssueEndingNotices, §7.3, §7.4 and §12.3\'s "accrued ≥ promised, placement ended, Record entry final" — BLOCKED BY staffing.ComposeOffer (offer_facts_unsourced): no offer, so no placement to give notice to; and by comms.template_versions being empty, so no notice template exists to prepare a batch with',
    () => {
      expect.fail('unreachable: see e2e.j1_practitioner_lifecycle_offer_blocked');
    },
  );
});
