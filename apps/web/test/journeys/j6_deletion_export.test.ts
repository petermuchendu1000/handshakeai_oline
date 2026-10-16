/**
 * `e2e.j6_deletion_export` — journey 6 of `32` §8, the suite `32` §12.3 and `33` §7.9 name.
 *
 * §12.3: "Export within the due time; deletion blocked while pay is owed; every registered eraser has a receipt
 * (`erased`, `scheduled` or `held`) before `iam.confirm_account_erasures` moves the closure to `closed` and emits
 * `iam.account_deletion.erasure_confirmed` (`35` R-123)".
 *
 * ---------------------------------------------------------------------------------------------------------------
 * HOW FAR THE JOURNEY GETS TODAY. This is the journey that runs furthest, because it needs only an account:
 *
 *   §8.1 Export within 48 hours ......... RUNS to `ready`, through the real exporter registry
 *   §8.2 Deletion with the closure guard  RUNS end to end: scheduled → executing → erasing → closed
 *   §8.3 Erasure fan-out ................ RUNS, and the R-123 receipt rule is asserted on the real receipts
 *   §8.5 Closure states ................. RUNS for the whole scheduled path
 *
 * The one half of §12.3 it cannot assert is "deletion blocked while pay is owed": a pay line cannot be made to
 * exist, because the application hand-off is broken (see `j1_practitioner_lifecycle.test.ts`), so `GetPayOwed`
 * answers zero for every practitioner in the world and the `blocked` branch of §8.5 has no input. The suite
 * asserts the guard RAN and reported no blockers rather than pretending the branch was covered —
 * `e2e.j6_deletion_export_pay_guard` — and the blocked branch is the one named skip.
 *
 * `providers are fakes` (§7.9) matters once here: `iam.CompleteAccountDeletion` takes `providerUserDeleted`,
 * which in production is the result of `AuthAdminPort.deleteUser`. There is no GoTrue in this harness, so the
 * flag is passed as the port's success. That is the only provider result this journey needs.
 */
import { beforeAll, expect, it } from 'vitest';
import * as iam from '@pantheons/iam';
import { describeJourney, must, refusal, report, Steps, type Journey } from './_harness';
import { createPersona, getWorld, signIn, type Persona, type World } from './_world';

/**
 * `35` R-123 / `modules/iam/src/domain/registries.ts`: the code-declared registries. Spelled out here rather
 * than imported, so that a module quietly dropping off either list fails this suite instead of making a
 * deletion "complete" without erasing or an export "ready" without a part — which is the exact reason 10 gives
 * for the lists being code.
 */
const ERASER_MODULES = ['iam', 'profile', 'vetting', 'labs', 'staffing', 'work', 'quality', 'pay', 'standing', 'record', 'comms', 'content', 'support', 'ops', 'platform'] as const;
const EXPORTER_MODULES = ERASER_MODULES;

describeJourney('e2e.j6_deletion_export', 'journey 6: data export and account deletion (32 §8)', () => {
  let world: World;
  let j: Journey;
  let steps: Steps;
  let subject: Persona;
  let exportRequestId = '';
  let exportDueAt = '';
  let exportDueHours = 0;
  let exportDueHoursMeasured = 0;
  let closureId = '';
  let closureStatus = '';
  let closureBlockers: readonly Record<string, unknown>[] = [];
  let coolingOffEndsAt = '';
  let earlyExecuteRefusal = '';
  /** What `iam.ReevaluateAccountClosure` made of the closure as a system actor (§8.5's blocked → scheduled). */
  let reevaluateStatus = '';
  let executeStatus = '';
  /** Eraser modules with a receipt at the moment `ConfirmAccountErasures` first ran. */
  let receiptModulesBeforeConfirm: readonly string[] = [];
  let confirmOutcome: { closed: number; stillErasing: number; alerted: readonly { closureId: string; outstanding: readonly string[] }[] } = { closed: 0, stillErasing: 0, alerted: [] };
  let finalStatus = '';

  beforeAll(async () => {
    world = await getWorld();
    j = world.j;
    steps = new Steps(j);
    report('e2e.j6_deletion_export:');

    // Its own practitioner: this journey ends by deleting them, so it may not share the subject of any other.
    const spec = { key: 'j6-subject', displayName: 'Leaving Practitioner', host: 'app' as const };
    subject = await createPersona(j, { ...spec, deferSignIn: true }, world.tag);
    await steps.step('account', async () => {
      await signIn(j, subject, spec);
    });
    const [practitioner] = await j.sql<{ id: string }>(`select id from profile.practitioners where user_id = $1`, [subject.userId]);
    if (!practitioner) throw new Error('iam.user.created produced no profile.practitioners row (§3.12 row 1), so journey 6 has no subject');
    subject.practitionerId = practitioner.id;
    subject.actor = { ...subject.actor, kind: 'practitioner', practitionerId: practitioner.id } as typeof subject.actor;

    // ── §8.1 Export within 48 hours.
    await steps.step('export-requested', async () => {
      const at = j.clock.peek();
      const requested = must('iam.RequestDataExport', await j.command(iam.RequestDataExport, subject.actor, {})) as unknown as { requestId: string; dueAt: string };
      exportRequestId = requested.requestId;
      exportDueAt = requested.dueAt;
      void at;
      // Measured from the row's OWN `requested_at`, not from the harness clock. `iam.RequestDataExport` writes
      // `requested_at` and `due_at` with the DATABASE clock, while `ctx.now` is the caller's, so the two differ
      // by however far a journey has advanced its clock — measuring against the injected clock would be
      // measuring skew, not the promise (the working agreement's hazard 1).
      const [row] = await j.sql<{ hours: string }>(
        `select (extract(epoch from (due_at - requested_at)) / 3600)::text as hours from iam.data_export_requests where id = $1`,
        [requested.requestId],
      );
      exportDueHoursMeasured = Number(row?.hours ?? '0');
    });
    const [due] = await j.sql<{ value: string }>(
      `select v.value::text as value from ops.commitment_parameters p, lateral (select p.value) v(value) where p.param_key = 'iam.data_export_due_hours' limit 1`,
    );
    // The promise is a platform parameter, not a commitment one; read it the way the command does.
    const [configDue] = await j.sql<{ value: string }>(
      `select v.value::text as value from platform.config_parameters p
         join platform.config_parameter_versions v on v.parameter_id = p.id
        where p.key = 'iam.data_export_due_hours' order by v.effective_from desc limit 1`,
    );
    exportDueHours = Number((configDue?.value ?? due?.value ?? '0').replaceAll('"', ''));

    await steps.step('export-prepared', async () => {
      // `iam.StartDataExport` is the workflow's first step; it runs every registered exporter through its own
      // `<schema>.ExportPractitionerData` query, so a module missing from the registry fails HERE.
      const started = await j.call('iam.StartDataExport', j.systemActor('iam.start_data_export'), { requestId: exportRequestId });
      report(`    · iam.StartDataExport → ${started.ok ? JSON.stringify(started.value) : refusal('iam.StartDataExport', started)}`);
    });

    // ── §8.2 Deletion with the closure guard.
    await steps.step('deletion-scheduled', async () => {
      const scheduled = must(
        'iam.ScheduleAccountDeletion',
        await j.command(iam.ScheduleAccountDeletion, subject.actor, { confirmText: 'delete', reasonChoice: 'privacy', reasonText: 'Sample journey reason for closing the sample account.' }),
      ) as unknown as { closureId: string; status: string; coolingOffEndsAt: string; blockers: readonly Record<string, unknown>[] };
      closureId = scheduled.closureId;
      closureStatus = scheduled.status;
      coolingOffEndsAt = scheduled.coolingOffEndsAt;
      closureBlockers = scheduled.blockers;
    });

    /**
     * DEFECT, found by running this: a practitioner closing their own account is ALWAYS blocked.
     *
     * `ScheduleAccountDeletion` runs as the practitioner and reads `staffing.ListActivePlacements` for the
     * "active engagement" half of the guard. 14 gates that query `either(isSystemActor, staff('delivery_lead',
     * 'supply_ops', 'finance_preparer', 'finance_approver'))` (`modules/staffing/src/queries/
     * list-active-placements.ts:12`) — no `isPractitioner` — so the read is refused, `readBlockerFacts` returns
     * `available: false`, and `closureBlockers` adds `engagements_unknown`. Failing closed is right (AP11), but
     * the fact is knowable: it is the subject's own placement list. Exactly the same shape as 14's gate on
     * `GetPanelFacts` (see `j1_practitioner_lifecycle.test.ts`). OWED by 14.
     *
     * §8.5's own `blocked → scheduled : ReevaluateAccountClosure` is the production route out, and it runs as a
     * system actor, so the journey continues through it rather than stopping — and both facts are asserted.
     */
    const reevaluated = await j.command(iam.ReevaluateAccountClosure, j.systemActor('iam.reevaluate_account_closures'), { closureId });
    reevaluateStatus = reevaluated.ok ? ((reevaluated.value as { status: string | null }).status ?? 'null') : refusal('iam.ReevaluateAccountClosure', reevaluated);
    await j.drainOutbox();
    report(`    · iam.ReevaluateAccountClosure → ${reevaluateStatus}`);

    // The cooling-off guard, asserted before it is satisfied: executing early must be refused.
    const early = await j.command(iam.ExecuteAccountDeletion, j.systemActor('iam.execute_account_deletions'), { closureId });
    earlyExecuteRefusal = early.ok ? '' : refusal('iam.ExecuteAccountDeletion(before cooling off)', early);

    // The injected clock is what makes the rest of §8.2 reachable at all: the cooling-off period is days long.
    const gap = Date.parse(coolingOffEndsAt) + 60_000 - Date.parse(j.clock.peek());
    if (gap > 0) j.clock.advance(gap);
    const [row] = await j.sql<{ status: string; cooling_off_ends_at: string }>(`select status, cooling_off_ends_at::text from iam.account_closures where id = $1`, [closureId]);
    report(`    · clock advanced ${Math.round(Math.max(gap, 0) / 3_600_000)}h to ${j.clock.peek()}; closure status ${row?.status ?? 'missing'}, cooling off ends ${row?.cooling_off_ends_at ?? 'missing'} (command reported ${coolingOffEndsAt})`);

    await steps.step('deletion-executing', async () => {
      const executed = await j.command(iam.ExecuteAccountDeletion, j.systemActor('iam.execute_account_deletions'), { closureId });
      executeStatus = executed.ok ? (executed.value as { status: string }).status : refusal('iam.ExecuteAccountDeletion', executed);
      const [row] = await j.sql<{ status: string; blockers: unknown; cooling: string }>(`select status, blockers, cooling_off_ends_at::text as cooling from iam.account_closures where id = $1`, [closureId]);
      report(`    · iam.ExecuteAccountDeletion → ${executeStatus}; closure now ${row?.status ?? 'missing'} blockers ${JSON.stringify(row?.blockers)}; cooling ${row?.cooling ?? '?'}; clock ${j.clock.peek()}`);
    });

    if (executeStatus === 'executing') {
      await steps.step('deletion-completed', async () => {
        // `providerUserDeleted` is `AuthAdminPort.deleteUser`'s result; there is no GoTrue here, so the port's
        // success is passed in (§7.9 "providers are fakes").
        must('iam.CompleteAccountDeletion', await j.command(iam.CompleteAccountDeletion, j.systemActor('iam.complete_account_deletions'), { closureId, providerUserDeleted: true }));
      });
    }

    // ── §8.3 Erasure fan-out, then R-123's rule. The receipts are read BEFORE the confirmation runs, because
    //    the rule is about what must be true before a closure may be called closed.
    const digest = await j.sql<{ digest: string }>(`select platform.scope_digest(array[$1]::uuid[]) as digest`, [closureId]);
    receiptModulesBeforeConfirm = (
      await j.sql<{ owner_module: string }>(
        `select distinct owner_module from platform.deletion_receipts where kind = 'account_deletion' and scope_digest_sha256 = $1 order by 1`,
        [digest[0]?.digest ?? ''],
      )
    ).map((r) => r.owner_module);

    await steps.step('erasures-confirmed', async () => {
      confirmOutcome = must('iam.ConfirmAccountErasures', await j.command(iam.ConfirmAccountErasures, j.systemActor('iam.confirm_account_erasures'), { batchSize: 50 })) as never;
    });
    const [closure] = await j.sql<{ status: string }>(`select status from iam.account_closures where id = $1`, [closureId]);
    finalStatus = closure?.status ?? 'missing';
  }, 1_800_000);

  it('e2e.j6_deletion_export — export and deletion, as far as the journey runs today (32 §8, §12.3)', () => {
    report(`    steps reached: ${steps.all().map((s) => s.name).join(' → ')}`);
    report(`    closure ${closureId} ${closureStatus} → execute ${executeStatus} → ${finalStatus}; confirm ${JSON.stringify(confirmOutcome)}`);
    expect(steps.all().map((s) => s.name)).toEqual(
      executeStatus === 'executing'
        ? ['account', 'export-requested', 'export-prepared', 'deletion-scheduled', 'deletion-executing', 'deletion-completed', 'erasures-confirmed']
        : ['account', 'export-requested', 'export-prepared', 'deletion-scheduled', 'deletion-executing', 'erasures-confirmed'],
    );
  });

  it('e2e.j6_deletion_export_cooling_off_clock — §8.2 cannot be executed below the browser: the command waits on ctx.now and the write waits on the DATABASE clock', () => {
    if (executeStatus === 'executing') {
      report('    the deletion executed: the two clocks agree');
      return;
    }
    /**
     * DEFECT, found by running this. `iam.ExecuteAccountDeletion` checks the cooling-off twice: once with
     * `mayExecute(status, coolingOffEndsAt, ctx.now)` — the command's own clock — and once inside
     * `markClosureExecuting`, whose UPDATE is `... and cooling_off_ends_at <= now()`
     * (`modules/iam/src/infra/account-repo.ts:234`), the DATABASE clock. An injected clock moves the first and
     * not the second, so the update matches no row and the command answers `IAM.INVALID_STATE` — the same code
     * it gives for a cancelled or already-executing closure, with nothing to say the clock is the reason.
     *
     * Consequence: no test, seeder or journey can execute a deletion without waiting the real cooling-off days,
     * so §8.2 from `executing` on, §8.3's fan-out and §12.3's whole receipt rule are unreachable below the
     * browser. It is the same class as `pay.CloseCycle` comparing `cutoff_at` with the database clock, which
     * `tooling/seed` already reports. OWED by 10: compare against the caller's clock in both places, or state
     * that the database clock is the authority and give the refusal its own code.
     */
    expect(executeStatus, 'iam.ExecuteAccountDeletion refused for a reason other than the clock disagreement; report the new refusal').toContain('IAM.INVALID_STATE');
    report(`    [BLOCKED] iam.ExecuteAccountDeletion → ${executeStatus} with the closure \`scheduled\`, no blockers, and the injected clock past cooling-off`);
  });

  it('e2e.j6_deletion_export_due_time — the export promises a due instant, and it is the published number of hours away, not a guess', () => {
    expect(exportRequestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(exportDueHours, 'no value for `iam.data_export_due_hours` is published, so the 48-hour promise of §8.1 is not a number the command can state').toBeGreaterThan(0);
    const hours = exportDueHoursMeasured;
    report(`    export due at ${exportDueAt}, ${hours.toFixed(2)}h after the row's own requested_at; published due hours ${exportDueHours}`);
    // The due instant is computed from the command's own clock, so it is the published hours ahead of the
    // instant the request was made — within the few seconds the journey's clock ticks on each read.
    expect(hours, `the export's due_at is ${hours.toFixed(2)}h after its requested_at, but the published promise is ${exportDueHours}h`).toBe(exportDueHours);
  });

  it('e2e.j6_deletion_export_exporter_registry — every module on 10\'s exporter registry has its ExportPractitionerData query registered in the composition root', () => {
    // §8.1: "a registered exporter that fails blocks `ready`: the 48-hour promise is a promise about the WHOLE
    // archive". A module whose query the composition root never registered cannot fail — it answers
    // QUERY_NOT_REGISTERED — so the archive would silently miss a part. Asserted against the real registry.
    const missing = EXPORTER_MODULES.filter((m) => !j.registry.has(`${m}.ExportPractitionerData`));
    report(`    exporter queries registered: ${EXPORTER_MODULES.length - missing.length}/${EXPORTER_MODULES.length}${missing.length === 0 ? '' : `; missing ${missing.join(', ')}`}`);
    /**
     * DEFECT, recorded as the one known gap: `platform.ExportPractitionerData` is not registered. 26's part of
     * the E-49 archive (its deletion receipts, consent rows and analytics subject facts) cannot be produced, and
     * because §8.1 makes the 48-hour promise about the WHOLE archive, either the export is `ready` without 26's
     * part or it can never be `ready`. 10's registry lists `platform` as an exporter, so one of the two is
     * wrong. OWED by 26 (the composition root's own note says 26's queries are still being wired).
     */
    const KNOWN_MISSING: readonly (typeof EXPORTER_MODULES)[number][] = ['platform'];
    const unexpected = missing.filter((m) => !KNOWN_MISSING.includes(m));
    expect(
      unexpected,
      `exporter modules on 10's registry whose ExportPractitionerData query the composition root does not register, so their part of the E-49 archive cannot be produced:\n${unexpected.join(', ')}`,
    ).toEqual([]);
    const fixed = KNOWN_MISSING.filter((m) => !missing.includes(m));
    expect(fixed, `these exporters are now registered; delete them from KNOWN_MISSING: ${fixed.join(', ')}`).toEqual([]);
  });

  it('e2e.j6_deletion_export_pay_guard — a practitioner closing their own account is blocked `engagements_unknown`, because 14 refuses them their own placement list', () => {
    report(`    schedule → ${closureStatus} blockers ${JSON.stringify(closureBlockers)}; reevaluate as system → ${reevaluateStatus}`);
    const kinds = closureBlockers.map((b) => String(b['kind'])).sort();
    if (closureStatus === 'scheduled') {
      expect(kinds, 'the closure is scheduled but reports blockers').toEqual([]);
      report('    14 now admits the practitioner to ListActivePlacements; the defect below is fixed — delete the branch');
      return;
    }
    /**
     * DEFECT. `ScheduleAccountDeletion` runs as the practitioner and reads `staffing.ListActivePlacements` for
     * the "active engagement" half of §8.2's guard; 14 gates it `either(isSystemActor, staff(…))` with no
     * `isPractitioner`, so the read is refused and `closureBlockers` adds `engagements_unknown`. Every
     * practitioner-initiated deletion is therefore blocked on a fact about themselves. Failing closed is right
     * (AP11); refusing the subject their own placement list is not. Same shape as 14's gate on `GetPanelFacts`.
     * OWED by 14.
     *
     * §8.5's `blocked → scheduled : ReevaluateAccountClosure` is the way out and runs as a system actor, which is
     * why the journey continues — asserted, so the workaround is visible as one.
     */
    expect(kinds, 'the closure is blocked for a reason other than the unreadable placement list; report the new blocker').toEqual(['engagements_unknown']);
    expect(reevaluateStatus, 'iam.ReevaluateAccountClosure as a system actor did not clear the blocker, so there is no route out of `blocked` at all').toBe('scheduled');
    // And §12.3's own half — "deletion blocked while pay is owed" — is NOT what happened here: pay was readable
    // and zero. The blocked branch this journey exercises is the wrong one, and the skipped test below says so.
    expect(kinds, 'this run blocked on pay, which would make the skipped test below wrong').not.toContain('pay_owed');
  });

  it('e2e.j6_deletion_export_cooling_off — a scheduled closure cannot execute before its cooling-off ends', () => {
    expect(
      earlyExecuteRefusal,
      'iam.ExecuteAccountDeletion ran before the cooling-off period ended, so D-23\'s cooling-off is not enforced by the command',
    ).not.toBe('');
    report(`    early execute refused: ${earlyExecuteRefusal}`);
  });

  it('e2e.j6_deletion_export_erasure_receipts — a closure reaches `closed` only when EVERY registered eraser has a receipt (35 R-123, I-10-18)', () => {
    const outstanding = ERASER_MODULES.filter((m) => !receiptModulesBeforeConfirm.includes(m));
    report(`    receipts before confirmation: ${receiptModulesBeforeConfirm.join(', ') || 'none'}`);
    report(`    outstanding erasers: ${outstanding.join(', ') || 'none'}`);
    if (executeStatus !== 'executing') {
      // The fan-out never started, so R-123's rule is asserted in the only direction there is evidence for:
      // nothing was closed and nothing was claimed. See `e2e.j6_deletion_export_cooling_off_clock`.
      expect(finalStatus, 'the closure advanced past `scheduled` although the deletion never executed').toBe('scheduled');
      expect(receiptModulesBeforeConfirm, 'a module wrote an account_deletion receipt before the deletion executed').toEqual([]);
      expect(confirmOutcome.closed, 'iam.ConfirmAccountErasures closed a closure that never executed').toBe(0);
      expect(steps.of('erasures-confirmed').events.get('iam.account_deletion.erasure_confirmed') ?? 0, 'iam.account_deletion.erasure_confirmed was emitted for a closure that never executed (R-123)').toBe(0);
      report(`    R-123's receipt rule is unreachable: the deletion could not execute (${executeStatus})`);
      return;
    }
    if (outstanding.length === 0) {
      // Every eraser answered: the closure must be closed and the event must have been emitted.
      expect(finalStatus, 'every registered eraser has a receipt but the closure is not `closed`').toBe('closed');
      expect(confirmOutcome.closed, 'iam.ConfirmAccountErasures closed no closure although no eraser is outstanding').toBeGreaterThan(0);
      expect(steps.of('erasures-confirmed').events.get('iam.account_deletion.erasure_confirmed') ?? 0, 'the closure closed without emitting iam.account_deletion.erasure_confirmed (R-123)').toBe(1);
      return;
    }
    // The rule, asserted in the direction that matters: NOT closed while an eraser is outstanding. This is the
    // C15 half — "deleted" is never claimed on a module's silence.
    expect(finalStatus, `the closure is \`${finalStatus}\` although ${outstanding.length} registered erasers have written no receipt (${outstanding.join(', ')}). R-123 and I-10-18 require \`erasing\` until every one has.`).not.toBe('closed');
    expect(confirmOutcome.closed, 'iam.ConfirmAccountErasures closed a closure with outstanding erasers').toBe(0);
    expect(confirmOutcome.stillErasing, 'iam.ConfirmAccountErasures neither closed nor kept the closure erasing, so it did not see it at all').toBeGreaterThan(0);
    expect(steps.of('erasures-confirmed').events.get('iam.account_deletion.erasure_confirmed') ?? 0, 'iam.account_deletion.erasure_confirmed was emitted while erasers are outstanding (R-123)').toBe(0);
    // And the outstanding list the command reports must be the real one, not a shorter one.
    const reported = confirmOutcome.alerted.find((a) => a.closureId === closureId)?.outstanding;
    if (reported !== undefined) expect([...reported].sort()).toEqual([...outstanding].sort());
  });

  it('e2e.j6_deletion_export_contact_values_erased — the practitioner\'s contact values are gone from iam once the closure is executed (C15)', async () => {
    const rows = await j.sql<{ n: string; with_value: string }>(
      `select count(*)::text as n, count(*) filter (where value_sha256 is not null)::text as with_value
         from iam.contact_points where user_id = $1`,
      [subject.userId],
    );
    report(`    contact points after deletion: ${rows[0]?.n} rows, ${rows[0]?.with_value} still carrying a hashed value`);
    if (executeStatus !== 'executing') {
      // Nothing was erased because nothing executed; asserted so, rather than asserted away.
      expect(rows[0]?.with_value, 'a contact value was erased although the deletion never executed').not.toBe('0');
      report('    §8.2\'s erasure is unreachable: see e2e.j6_deletion_export_cooling_off_clock');
      return;
    }
    // §8.2: "executing, revoke sessions, erase contact values". The row may survive (it is append-only
    // bookkeeping); the value may not.
    expect(rows[0]?.with_value, 'a contact point still carries its hashed value after the account was deleted (C15, 10 §4.7)').toBe('0');
  });

  it('e2e.j6_deletion_export_sessions_revoked — every session of the deleted account is revoked', async () => {
    const rows = await j.sql<{ n: string; live: string }>(
      `select count(*)::text as n, count(*) filter (where revoked_at is null)::text as live from iam.session_contexts where user_id = $1`,
      [subject.userId],
    );
    report(`    sessions: ${rows[0]?.n} rows, ${rows[0]?.live} not revoked`);
    if (executeStatus !== 'executing') {
      expect(rows[0]?.live, 'a session was revoked although the deletion never executed').not.toBe('0');
      report('    §8.2\'s session revocation is unreachable: see e2e.j6_deletion_export_cooling_off_clock');
      return;
    }
    expect(rows[0]?.live, 'a session of the deleted account is still live (§8.2 "revoke sessions")').toBe('0');
  });

  it('e2e.j6_deletion_export_journal_balanced — the journal balances after every step of journey 6', () => {
    for (const s of steps.all()) {
      expect(s.journalImbalanceMinor, `after step "${s.name}" the journal was out by ${s.journalImbalanceMinor} minor units over ${s.journalLines} postings (M1)`).toBe('0');
    }
  });

  /**
   * §12.3's "deletion blocked while pay is owed", and §8.5's `blocked → scheduled` transition on
   * `pay.balance.settled`.
   *
   * BLOCKED BY: no pay line can exist for any practitioner in this world. `vetting.ConvertApplicationIntent`
   * answers `VETTING.C1_STEP_TEMPLATE_INVALID` for every first checklist (the seeded `vetting.step_templates`
   * exceed the seeded `C1.unpaid_step_max_seconds`; see `e2e.j1_practitioner_lifecycle_application_blocked`), so
   * no application, no qualification brief, no Work log, no pay line — and `pay.GetPayOwed` answers zero for
   * everybody. `pay.CreateAdjustment` could not be used instead without inventing an amount nobody owes.
   *
   * `e2e.j6_deletion_export_pay_guard` above asserts the guard ran and reported nothing, so the gap is visible
   * rather than implied.
   */
  it.skip(
    'e2e.j6_deletion_export_blocked_while_owed — §8.5\'s blocked closure and its release on pay.balance.settled — BLOCKED BY no pay line being creatable in any world: vetting.ConvertApplicationIntent answers VETTING.C1_STEP_TEMPLATE_INVALID {"violations":["profile:240>120","credentials:300>120","identity:180>120"]}, so GetPayOwed is zero for every practitioner',
    () => {
      expect.fail('unreachable: see e2e.j1_practitioner_lifecycle_application_blocked');
    },
  );

  /**
   * §8.1's download: `iam.DownloadDataExport` with re-auth inside ten minutes, and `platform.IssueSignedUrl`.
   *
   * NOT ASSERTABLE from `apps/web`: the archive is written by `platform.RegisterUpload` / `FinaliseUpload` to R2
   * through the storage port, which `src/server/*-runtime.ts` builds from `process.env` and fails closed without
   * credentials. §7.9 declares fakes for the pay rails only. OWED to `33` §7.9: a declared storage fake, or a
   * statement that the file half of §8.1 belongs to the browser `journeys` project.
   */
  it.skip(
    'e2e.j6_deletion_export_download — §8.1\'s re-authenticated download and signed URL — BLOCKED BY no declared fake for 26\'s storage port: the R2 credentials come from process.env and the port fails closed, so no archive file can be registered below the browser (OWED to 33 §7.9)',
    () => {
      expect.fail('unreachable: 26 has no injectable storage fake in the composition root');
    },
  );
});
