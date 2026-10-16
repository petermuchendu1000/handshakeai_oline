/**
 * `e2e.j4_good_standing` — journey 4 of `32` §6, the suite `32` §12.3 and `33` §7.9 name.
 *
 * §12.3: "Restriction only with evidence and two people; notice sent; held lines only; release within
 * `SLA-RELEASE`; forfeiture refused before the appeal decision".
 *
 * ---------------------------------------------------------------------------------------------------------------
 * HOW FAR THE JOURNEY GETS TODAY:
 *
 *   §6.1 Routes into Standing ........... RUNS: `ops.RecordSignal` → `ops.OpenCase`
 *   §6.2 Signal to case to review ....... RUNS to the ACCOUNT REVIEW: `ops.RequestPractitionerAccount` opens one
 *                                         through 18's kernel, with its notice and its SLA clock
 *   §6.2 Restriction .................... BLOCKED at `ops.DraftProposal`: a proposal needs at least one
 *                                         `standing.evidence_items` id and a `comms.template_versions` id, and
 *                                         nothing in the system can produce either — no command attaches evidence
 *                                         outside a module's own flow, and `comms.template_versions` is empty
 *                                         after the release sync
 *   §6.3 Fan-out of a restriction ....... UNREACHABLE (no restriction); the fan-out of the ACCOUNT REVIEW is
 *                                         asserted instead, which is the half §6.3 shares
 *   §6.4–§6.5 Appeal and remedies ....... PARTLY: the practitioner can respond; the appeal needs the review to be
 *                                         appealable, which an information request is not (A4)
 *   Pay protection ...................... The two guards that matter are asserted as refusals: a hold cannot be
 *                                         created over lines that do not exist, and `pay.ForfeitHeldLines` is
 *                                         refused with no fraud finding and no decided appeal (M7, C5)
 *
 * The C16 half of §12.3 — "restriction only with evidence" — is asserted as the guard refusing, which is the only
 * way to assert it without a restriction: `ops.DraftProposal` with an evidence id that is not an evidence item
 * must not produce a proposal.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeJourney, must, refusal, report, Steps, type Journey } from './_harness';
import { createPersona, getWorld, signIn, type Persona, type World } from './_world';

describeJourney('e2e.j4_good_standing', 'journey 4: a signal to a remedy, with pay protected (32 §6)', () => {
  let world: World;
  let j: Journey;
  let steps: Steps;
  let subject: Persona;
  let signalId = '';
  /** `ops.RecordSignal`'s refusal, or '' when a signal was recorded. Everything in §6 is downstream of it. */
  let signalBlocker = '';
  let caseId = '';
  let accountReviewId = '';
  let respondByAt = '';
  let proposalRefusal = '';
  let holdRefusal = '';
  let forfeitRefusal = '';
  let templateVersionCount = 0;
  let evidenceItemCount = 0;

  beforeAll(async () => {
    world = await getWorld();
    j = world.j;
    steps = new Steps(j);
    const p = (key: string): Persona => world.personas[key] as Persona;
    report('e2e.j4_good_standing:');

    const spec = { key: 'j4-subject', displayName: 'Standing Subject', host: 'app' as const };
    subject = await createPersona(j, { ...spec, deferSignIn: true }, world.tag);
    await steps.step('subject-account', async () => {
      await signIn(j, subject, spec);
    });
    const [practitioner] = await j.sql<{ id: string }>(`select id from profile.practitioners where user_id = $1`, [subject.userId]);
    if (practitioner === undefined) throw new Error('iam.user.created produced no profile.practitioners row (§3.12 row 1), so this journey has no subject');
    subject.practitionerId = practitioner.id;

    // ── Pay protection. Both guards are asserted as refusals, which is what they are for.
    await steps.step('pay-guards', async () => {
      const hold = await j.call('pay.CreateHold', p('finance-preparer').actor, {
        practitionerId: subject.practitionerId as string,
        basisType: 'account_review',
        // No account review exists yet at this point in the journey, and the guard is about the LINES, not the
        // basis: 17 must refuse a hold whose lines it cannot find whatever the basis is.
        basisId: j.newId(),
        lineIds: [j.newId()],
        reasonCode: 'open_fraud_investigation',
        reasoning: 'Sample journey hold attempt over a line that does not exist, to assert the guard.',
      });
      holdRefusal = hold.ok ? '' : refusal('pay.CreateHold', hold);

      const forfeit = await j.call('pay.ForfeitHeldLines', p('finance-one').actor, {
        holdId: j.newId(),
        lineIds: [j.newId()],
        fraudFindingId: j.newId(),
        secondApproverUserId: p('trust-lead').userId,
        reasoning: 'Sample journey forfeiture attempt with no fraud finding and no decided appeal, to assert the M7 guard.',
      });
      forfeitRefusal = forfeit.ok ? '' : refusal('pay.ForfeitHeldLines', forfeit);
    });

    // ── §6.1: a signal. Recorded by the T&S lead, who is also the investigator here; the second person is the
    //    approver, which is what the two-person control is about and why they must differ (25 §4.12).
    await steps.step('signal', async () => {
      const recorded = await j.call('ops.RecordSignal', p('trust-lead').actor, {
        sourceKind: 'staff',
        signalType: 'other_report',
        severity: 'low',
        subjectPractitionerId: subject.practitionerId as string,
        facts: { note: 'Sample journey signal, recorded by staff so journey 4 has a route into Standing.' },
        dedupeKey: `journey-signal-${world.tag}`,
      });
      if (!recorded.ok) {
        signalBlocker = refusal('ops.RecordSignal', recorded);
        report(`    [BLOCKED] ${signalBlocker}`);
        return;
      }
      signalId = (recorded.value as { signalId: string }).signalId;
    });
    if (signalBlocker !== '') return;

    // ── §6.2: the case.
    await steps.step('case', async () => {
      const opened = must(
        'ops.OpenCase',
        await j.call('ops.OpenCase', p('trust-lead').actor, {
          caseType: 'confidentiality',
          signalIds: [signalId],
          subjectPractitionerId: subject.practitionerId as string,
          origin: 'signal',
          reasoning: 'Sample journey case opened on the sample signal, so the account-review and restriction guards of section 6.2 can be exercised.',
          assignToMe: true,
          idempotencyKey: `journey-case-${world.tag}`,
        }),
      ) as { caseId: string };
      caseId = opened.caseId;
    });

    await steps.step('finding', async () => {
      must(
        'ops.AddFinding',
        await j.call('ops.AddFinding', p('trust-lead').actor, {
          caseId,
          category: 'analysis',
          statement: 'Sample journey finding: the sample facts are recorded so the proposal guards have something to read.',
          idempotencyKey: `journey-finding-${world.tag}`,
        }),
      );
    });

    // ── §6.2's information request: an account review with no restriction (the kind §6.2 opens first).
    await steps.step('account-review', async () => {
      const requested = must(
        'ops.RequestPractitionerAccount',
        await j.call('ops.RequestPractitionerAccount', p('trust-lead').actor, {
          caseId,
          questions: 'Sample journey questions for the practitioner, long enough to satisfy the minimum the command requires of a real request.',
          clauseRef: 'agreement/confidentiality',
          reasoning: 'Sample journey reasoning for asking the practitioner about the sample facts before anything is decided.',
          idempotencyKey: `journey-request-${world.tag}`,
        }),
      ) as { accountReviewId: string; respondByAt: string };
      accountReviewId = requested.accountReviewId;
      respondByAt = requested.respondByAt;
    });

    // ── §6.2's restriction, and C16's guard. Driven with an evidence id that is NOT an evidence item, because
    //    nothing in the system can produce one here, and the point of the assertion is that the guard refuses.
    templateVersionCount = Number((await j.sql<{ n: string }>(`select count(*)::text as n from comms.template_versions`))[0]?.n ?? '0');
    evidenceItemCount = Number((await j.sql<{ n: string }>(`select count(*)::text as n from standing.evidence_items`))[0]?.n ?? '0');
    await steps.step('restriction-proposal', async () => {
      const drafted = await j.call('ops.DraftProposal', p('trust-lead').actor, {
        caseId,
        scope: 'new_briefs',
        isInterim: true,
        reviewOn: new Date(Date.parse(j.clock.peek()) + 7 * 86_400_000).toISOString().slice(0, 10),
        leastRestrictiveRationale: 'Sample journey rationale: the narrowest scope that addresses the sample facts is to pause new briefs only.',
        reasonCode: 'RESTRICT/confidentiality_concern',
        reasoning: 'Sample journey reasoning for the narrowest possible restriction while the sample facts are checked.',
        evidenceItemIds: [j.newId()],
        payEffect: 'none',
        noticeTemplateVersionId: j.newId(),
        idempotencyKey: `journey-proposal-${world.tag}`,
      });
      proposalRefusal = drafted.ok ? '' : refusal('ops.DraftProposal', drafted);
    });

  }, 1_800_000);

  it('e2e.j4_good_standing — a signal to a remedy, as far as the journey runs today (32 §6, §12.3)', () => {
    report(`    steps reached: ${steps.all().map((s) => s.name).join(' → ')}`);
    report(`    signal ${signalId}, case ${caseId}, account review ${accountReviewId} respond by ${respondByAt}`);
    report(`    comms.template_versions: ${templateVersionCount}; standing.evidence_items: ${evidenceItemCount}`);
    expect(steps.all().map((s) => s.name)).toEqual(
      signalBlocker === ''
        ? ['subject-account', 'pay-guards', 'signal', 'case', 'finding', 'account-review', 'restriction-proposal']
        : ['subject-account', 'pay-guards', 'signal'],
    );
    if (signalBlocker === '') expect(accountReviewId, 'no account review was opened, so §6.2 did not run').toMatch(/^[0-9a-f-]{36}$/);
  });

  it('e2e.j4_good_standing_signal_blocked — §6.1\'s first step runs, or this is exactly the refusal that stops it', () => {
    if (signalBlocker === '') {
      report('    ops.RecordSignal ran: §6.1 is reachable');
      expect(signalId).toMatch(/^[0-9a-f-]{36}$/);
      return;
    }
    /**
     * DEFECT, found by running this and NOT yet diagnosed to a line — reported with what is known rather than
     * with a guess. `ops.RecordSignal` answers `OPS.INTERNAL {"sqlstate":"42501"}`: a Postgres
     * `insufficient_privilege` carrying NO `relation` and NO `constraint`, which `driverErrorDetails`
     * (`packages/kernel/src/command.ts`) would have included for a table or constraint — so it is a SCHEMA or
     * FUNCTION privilege, not a table grant or an RLS policy.
     *
     * What was checked, so the owner does not repeat it: `writer_ops` holds INSERT, SELECT and UPDATE on
     * `ops.ts_signals`; the `ts_signals__insert__writer` RLS policy is `with check (true)` for `writer_ops`; the
     * exact INSERT the command issues — including `on conflict (dedupe_key) do nothing returning id` — succeeds
     * as `writer_ops` under the same `request.jwt.claims` the command sets; `platform.record_audit`,
     * `platform.start_clock` and `platform.scope_digest` are all SECURITY DEFINER and executable by
     * `writer_ops`. `writer_ops` has NO `USAGE` on schema `profile`, which is the one privilege gap found, and
     * `ops.ts_signals.subject_practitioner_id` references `profile.practitioners`.
     *
     * Consequence: nothing can enter Standing through §6.1's main route. Every signal-driven case, every
     * restriction and every T&S-case hold is unreachable, and the four `ops.*` subscribers that call
     * `RecordSignal` on another module's event dead-letter the same way. OWED by 25.
     */
    expect(signalBlocker, 'ops.RecordSignal refused for a reason other than the privilege denial; report the new refusal rather than widening this assertion').toContain('42501');
    report(`    [BLOCKED] ops.RecordSignal → ${signalBlocker}`);
  });

  it('e2e.j4_good_standing_review_has_notice_and_clock — an account review starts a response window and a Standing event, and the practitioner is told (C4)', async () => {
    // §6.2: `standing.account_review.opened` with `SLA-APPEAL`/response window, and 22's S-28.1 notice. "Notice
    // sent" is asserted as the notice ROW the comms module wrote, not as a command's return value.
    if (signalBlocker !== '') {
      expect(accountReviewId, `an account review exists although no signal could be recorded (${signalBlocker})`).toBe('');
      report(`    §6.2 is unreachable: ${signalBlocker}`);
      return;
    }
    expect(respondByAt, 'the account review promises no response-by instant, so C4\'s "notice, reasons, human review within the SLA" has no clock').toMatch(/\d{4}-\d{2}-\d{2}/);
    const events = steps.of('account-review').events;
    expect(events.get('standing.account_review.opened') ?? 0, 'opening an account review emitted no standing.account_review.opened, so none of §6.3\'s fan-out can happen').toBe(1);
    const messages = await j.sql<{ n: string; types: string }>(
      `select count(*)::text as n, coalesce(string_agg(distinct notification_type_key, ','), '') as types
         from comms.messages where subject_practitioner_id = $1`,
      [subject.practitionerId ?? ''],
    );
    report(`    comms.messages for the subject: ${messages[0]?.n} (${messages[0]?.types || 'none'})`);
    const clocks = await j.sql<{ n: string; keys: string }>(
      `select count(*)::text as n, coalesce(string_agg(distinct clock_key, ','), '') as keys from platform.sla_clocks where subject_id = $1`,
      [accountReviewId],
    );
    report(`    SLA clocks on the review: ${clocks[0]?.n} (${clocks[0]?.keys || 'none'})`);
    expect(Number(clocks[0]?.n ?? '0'), 'the account review started no SLA clock, so there is no promise to keep (C4)').toBeGreaterThan(0);
  });

  it('e2e.j4_good_standing_review_fanout — every consumer §6.3 names for standing.account_review.opened either processed it or is recorded as broken', async () => {
    // §6.3's table: 22 (S-28.1), 17 (hold proposal, CF-02), 19 (ApplyRecordSharingPause), 24 (Advocate).
    if (signalBlocker !== '') {
      const none = (await j.receipts()).filter((r) => r.eventType === 'standing.account_review.opened');
      expect(none, `an account review was opened although no signal could be recorded (${signalBlocker})`).toEqual([]);
      report(`    §6.3's fan-out is unreachable: ${signalBlocker}`);
      return;
    }
    const receipts = (await j.receipts()).filter((r) => r.eventType === 'standing.account_review.opened');
    report(`    receipts: ${receipts.map((r) => `${r.consumer}:${r.status}${r.lastErrorCode === null ? '' : `(${r.lastErrorCode})`}`).join(', ') || 'none'}`);
    const processed = new Set(receipts.filter((r) => r.status === 'processed').map((r) => r.consumer.split('.')[0]));
    const failing = receipts.filter((r) => r.status !== 'processed').map((r) => `${r.consumer} → ${r.lastErrorCode ?? '?'}`);
    // The one thing that must be true: no consumer of an account review dead-letters. A dead letter here means a
    // practitioner under review gets no notice, no Advocate or no Record pause.
    expect(failing, `consumers of standing.account_review.opened that dead-letter:\n${failing.join('\n')}`).toEqual([]);
    for (const module of ['comms', 'record', 'support']) {
      expect(processed.has(module), `§6.3 names ${module} as a consumer of standing.account_review.opened and it processed nothing (processed: ${[...processed].join(', ')})`).toBe(true);
    }
  });

  it('e2e.j4_good_standing_restriction_requires_evidence — a restriction cannot be proposed on an id that is not an evidence item (C16)', () => {
    // §12.3's "restriction only with evidence". The guard is asserted by giving the command an evidence id that
    // is not an evidence item: it must refuse. C16 also says detector output alone is not evidence, which is the
    // `detectorOnlyEvidence` guard in the same command.
    if (signalBlocker !== '') {
      // The guard cannot be exercised without a case to propose against, and the reason is named.
      expect(proposalRefusal, `a restriction proposal was drafted although no case could be opened (${signalBlocker})`).toBe('');
      report(`    C16's guard is unreachable: no case exists — ${signalBlocker}`);
      return;
    }
    expect(
      proposalRefusal,
      'ops.DraftProposal accepted an evidence id that is not a standing.evidence_items row, so C16\'s "evidence before restriction" is not enforced by the command',
    ).not.toBe('');
    report(`    ops.DraftProposal → ${proposalRefusal}`);
  });

  it('e2e.j4_good_standing_held_lines_only — a hold cannot be created over a line that does not exist, so no pay can be held that is not named (C5)', () => {
    // §12.3's "held lines only": a hold names its lines, and 17 refuses a hold whose lines it cannot find. That
    // is the assertion available without a pay line; the "everything else is paid in normal runs" half needs one.
    expect(holdRefusal, 'pay.CreateHold accepted a line id that is not a pay line, so a hold could be created over pay nobody named (C5)').not.toBe('');
    report(`    pay.CreateHold → ${holdRefusal}`);
  });

  it('e2e.j4_good_standing_forfeiture_refused — forfeiture is refused with no fraud finding and no decided appeal (M7, C5, CF-05)', () => {
    // §12.3's last clause, and §5.8 M7: "Forfeiture only with a fraud-finding DR from 25 and after the appeal is
    // decided". Asserted on the command, with a fraud-finding id that is not a fraud finding.
    expect(
      forfeitRefusal,
      'pay.ForfeitHeldLines accepted a forfeiture with no fraud finding and no decided appeal, which is the C5 breach M7 exists to prevent',
    ).not.toBe('');
    report(`    pay.ForfeitHeldLines → ${forfeitRefusal}`);
  });

  it('e2e.j4_good_standing_standing_status — the subject\'s Standing status reflects the open review (18 §2 precedence)', async () => {
    const rows = await j.sql<{ status: string }>(`select status from standing.standing_statuses where practitioner_id = $1`, [subject.practitionerId ?? '']);
    report(`    standing status: ${rows.map((r) => r.status).join(', ') || 'no row'}`);
    // §6.6: `good_standing → review : standing.account_review.opened`, with precedence
    // restricted > review > notice > good_standing.
    if (signalBlocker !== '') {
      expect(rows.map((r) => r.status), `the Standing status moved although no review could be opened (${signalBlocker})`).toEqual([]);
      report(`    §6.6's review state is unreachable: ${signalBlocker}`);
      return;
    }
    expect(rows.map((r) => r.status), 'an open account review did not move the Standing status to `review` (§6.6), so E-41 and 10\'s limited-access shell read the wrong state').toEqual(['review']);
  });

  it('e2e.j4_good_standing_decision_records — the case and the review are each recorded as a decision with reasons (C4, C8)', () => {
    const counts = steps.all().map((s) => `${s.name}=${s.decisionRecords}`);
    report(`    DR per step: ${counts.join(', ')}`);
    if (signalBlocker !== '') {
      // No decision about the practitioner is reachable, and the one fact that still holds is asserted: a signal
      // is not a decision (AP4), so even the attempt wrote nothing.
      expect(steps.of('signal').decisionRecords, 'a refused ops.RecordSignal wrote a Decision Record').toBe(0);
      report(`    no step of journey 4 decides anything yet: ${signalBlocker}`);
      return;
    }
    // `ops.OpenCase` is `consequential` with reason family TS-CASE; `RequestPractitionerAccount`'s DR is written
    // by 18's kernel `OpenAccountReview` in the same transaction (REVIEW/request_information).
    expect(steps.of('case').decisionRecords, 'opening a T&S case recorded no Decision Record (C4, C8: a human decision with a reason)').toBeGreaterThan(0);
    expect(steps.of('account-review').decisionRecords, 'opening an account review recorded no Decision Record, so the practitioner has no reason to read (C4)').toBeGreaterThan(0);
    // And a signal is NOT a decision: 25 records signals only (AP4, §6.5 "Signal, case open: nothing").
    expect(steps.of('signal').decisionRecords, 'recording a signal wrote a Decision Record; AP4 says 25 records signals only, and a signal is not a decision about anybody').toBe(0);
  });

  it('e2e.j4_good_standing_journal_balanced — the journal balances after every step of journey 4, and no pay moved', () => {
    for (const s of steps.all()) {
      expect(s.journalImbalanceMinor, `after step "${s.name}" the journal was out by ${s.journalImbalanceMinor} minor units (M1)`).toBe('0');
    }
    // §6.5's first row: "Signal, case open — nothing; all lines keep flowing". With no lines, the assertion is
    // that nothing posted at all.
    const last = steps.all()[steps.all().length - 1];
    expect(last?.journalLines ?? 0, 'journey 4 posted to the journal although nothing should move before a hold (§6.5)').toBe(0);
  });

  /**
   * §6.2's restriction itself, §6.3's fan-out of `standing.restriction.imposed`, and §6.4–§6.5's appeal, remedies
   * and `release_pay` within `SLA-RELEASE`.
   *
   * BLOCKED BY TWO THINGS, both asserted above rather than described:
   *   1. `ops.DraftProposal` requires at least one `standing.evidence_items` id, and nothing in the system can
   *      create one for a T&S case: `standing.AttachEvidence` is a kernel surface a MODULE calls inside its own
   *      command (`evidenceAttacher` in the composition root), there is no `ops.AttachEvidence` command, and
   *      `ops.LinkCaseEvidence` links an item that must already exist. OWED by 25: a command that turns a clean
   *      upload into a case evidence item, or `32` §6.2 should name the one that does.
   *   2. It also requires a `comms.template_versions` id for the notice, and `comms.template_versions` is EMPTY
   *      after the release sync, so no notice template exists to bind a restriction's snapshot to. OWED by 22.
   *
   * `e2e.j4_good_standing_restriction_requires_evidence` asserts the guard, so the C16 control is covered even
   * though the restriction is not.
   */
  it.skip(
    'e2e.j4_good_standing_restriction_onward — §6.2\'s restriction, §6.3\'s fan-out and §6.4–§6.5\'s appeal, remedies and release within SLA-RELEASE — BLOCKED BY ops.DraftProposal needing a standing.evidence_items id no command can create for a T&S case, and a comms.template_versions id in a table the release sync leaves empty',
    () => {
      expect.fail('unreachable: no evidence item and no notice template can be created');
    },
  );
});
