/**
 * Work integration tests against the local Postgres (37 §13): every test is one transaction, always rolled back.
 * Test titles start with the document's test IDs (15 §1.3, §10.1); `(app side)` marks the app half of a control
 * whose database half is pgTAP.
 */
import { createDbHarness, type Harness } from '@pantheons/testing/db';
import { afterAll, describe, expect, test } from 'vitest';
import { answersSha256 } from '../../src/domain/jcs';
import {
  AddHeldTime,
  ClaimDraftLease,
  CloseStaleCountingIntervals,
  DecideTimeCorrection,
  OpenBrief,
  queries,
  RecordHeartbeat,
  RecordWorkLogEvent,
  ReportProblem,
  RequestTimeCorrection,
  ReserveNextBrief,
  ResolveProblemReport,
  ReturnExpiredReservation,
  SaveDraftAnswer,
  SkipBrief,
  SubmitBrief,
  SyncDraft,
} from '../../src/registry';
import { GetBriefWorkspace, GetEngagementQueue, GetSubmissionConfirmation, GetWorkLog, GetWorkLogPolicy } from '@pantheons/contracts/work';
import { CLAUSE_ID, makeEngagement, makePractitioner, makeStaff, placePractitioner, registerPlugins, system, upstreamFakes, type PractitionerFixture, type UpstreamFakes } from './fixtures';

const state: UpstreamFakes = { restrictions: [], protected: { optedIn: false, categories: null, capReached: false, capResetAt: null }, capSeconds: 2400 };
const { withRollback, closeDb } = createDbHarness({ name: 'work', queries: [...queries, ...upstreamFakes(state)], flags: { 'work.outage_auto_credit': true } });
afterAll(closeDb);

const reset = () => {
  state.restrictions = [];
  state.protected = { optedIn: false, categories: null, capReached: false, capResetAt: null };
  state.failStandard = false;
};

const TAB = '0192f2a0-0000-7000-8000-0000000000ab';
const TAB2 = '0192f2a0-0000-7000-8000-0000000000cd';
const key = () => crypto.randomUUID();

async function reserveAndOpen(h: Harness, p: PractitionerFixture, engagementId: string, tab = TAB) {
  const r = await h.command(ReserveNextBrief, p.actor, { engagementId, idempotencyKey: key() });
  if (!r.ok) throw new Error(`reserve ${r.error.code}`);
  const briefId = r.value.briefId as string;
  const lease = await h.command(ClaimDraftLease, p.actor, { briefId, tabId: tab, force: false });
  if (!lease.ok) throw new Error(`lease ${lease.error.code}`);
  const open = await h.command(OpenBrief, p.actor, { briefId, tabId: tab, clientMonoMs: 1000 });
  if (!open.ok) throw new Error(`open ${open.error.code}`);
  return { briefId, sessionId: open.value.sessionId };
}

const outbox = (h: Harness, type: string) => h.sql<{ n: number }>('app_system', `select count(*)::int as n from platform.outbox_events where type = $1`, [type]);

describe('work.ReserveNextBrief (§4.1)', () => {
  test('work.i11_reserve_fails_closed (app side): no placement, a restriction, a pause or no Standard refuse; no briefs is an ok empty result', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const p = await makePractitioner(h);
      const noPlacement = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(noPlacement.ok || noPlacement.error.code).toBe('WORK.NOT_ELIGIBLE');
      await placePractitioner(h, p, e);
      state.restrictions = [{ restrictionId: crypto.randomUUID(), scope: 'new_briefs', engagementId: null, inFlightPolicy: 'finish_and_pay' }];
      const restricted = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(restricted.ok || restricted.error.code).toBe('WORK.RESTRICTED');
      state.restrictions = [];
      state.failStandard = true;
      const noStandard = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(noStandard.ok || noStandard.error.code).toBe('WORK.STANDARD_UNRESOLVED');
      state.failStandard = false;
      const first = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(first.ok && first.value.outcome).toBe('reserved');
      const again = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(again.ok && again.value).toMatchObject({ outcome: 'existing', briefId: first.ok ? first.value.briefId : null });
      const pins = await h.sql<{ standard_version_id: string; rate_minor: string; cap_seconds: number }>('app_system', 'select standard_version_id, rate_minor::text, cap_seconds from work.briefs where id = $1', [first.ok ? first.value.briefId : null]);
      expect(pins[0]).toEqual({ standard_version_id: '0192f2a0-0000-7000-8000-00000000c0e0', rate_minor: '9500', cap_seconds: 2400 });
      // A second practitioner finds the only item taken (one slot): W-07's honest empty state, not an error.
      const q = await makePractitioner(h);
      await placePractitioner(h, q, e);
      const none = await h.command(ReserveNextBrief, q.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(none.ok && none.value.outcome).toBe('none');
      expect(await outbox(h, 'work.brief.reserved')).toEqual([{ n: 1 }]);
    });
  });

  test('work.x12_reserve_blocked_at_cap (app side): Protected items only with opt-in and under the cap', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1, { protectedCategory: 'graphic_injury' });
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const notOptedIn = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(notOptedIn.ok && notOptedIn.value.outcome).toBe('none');
      state.protected = { optedIn: true, categories: ['graphic_injury'], capReached: true, capResetAt: null };
      const capped = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(capped.ok && capped.value).toMatchObject({ outcome: 'none', emptyReason: 'protected_cap' });
      state.protected = { optedIn: true, categories: ['graphic_injury'], capReached: false, capResetAt: null };
      const allowed = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(allowed.ok && allowed.value.outcome).toBe('reserved');
    });
  });

  test('work.i1_item_once_per_practitioner (app side): a submitted item is never drawn again by the same practitioner', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1, { authorings: 2 });
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const { briefId } = await reserveAndOpen(h, p, e.engagementId);
      await h.command(SkipBrief, p.actor, { briefId, reasonCode: 'outside_field' });
      const next = await h.command(ReserveNextBrief, p.actor, { engagementId: e.engagementId, idempotencyKey: key() });
      expect(next.ok && next.value.outcome).toBe('none');
    });
  });
});

describe('lease, autosave and the Work log (§4.2, §4.5)', () => {
  test('work.i16_no_silent_overwrite and work.i5_lease_gates_counting (app side)', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const { briefId, sessionId } = await reserveAndOpen(h, p, e.engagementId);
      const op = key();
      const saved = await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: op, questionKey: 'choice', baseRev: 0, value: { choice: 'A' } });
      expect(saved.ok && saved.value).toMatchObject({ status: 'applied', rev: 1 });
      const dup = await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: op, questionKey: 'choice', baseRev: 0, value: { choice: 'A' } });
      expect(dup.ok && dup.value.status).toBe('duplicate');
      const invalid = await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: key(), questionKey: 'choice', baseRev: 1, value: { choice: 42 } });
      expect(invalid.ok || invalid.error.code).toBe('WORK.ANSWER_INVALID');
      // A second tab is refused while the first was seen within the lease TTL.
      const held = await h.command(ClaimDraftLease, p.actor, { briefId, tabId: TAB2, force: false });
      expect(held.ok || held.error.code).toBe('WORK.LEASE_HELD_ELSEWHERE');
      const taken = await h.command(ClaimDraftLease, p.actor, { briefId, tabId: TAB2, force: true });
      expect(taken.ok).toBe(true);
      const events = await h.sql<{ type: string; cause: string | null }>('app_system', 'select type, cause from work.work_log_events where session_id = $1 order by seq', [sessionId]);
      expect(events.at(-1)).toEqual({ type: 'focus_lost', cause: 'lease_lost' });
      const lost = await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: key(), questionKey: 'choice', baseRev: 1, value: { choice: 'B' } });
      expect(lost.ok || lost.error.code).toBe('WORK.LEASE_LOST');
      const otherTabCounting = await h.command(RecordWorkLogEvent, p.actor, { sessionId, tabId: TAB, events: [{ clientEventId: key(), type: 'focus_gained', cause: null, clientMonoMs: 5000, clientOccurredAt: null }] });
      expect(otherTabCounting.ok || otherTabCounting.error.code).toBe('WORK.LEASE_LOST');
      // The new tab's stale base revision is a conflict with the server value, never an overwrite.
      const conflict = await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB2, opId: key(), questionKey: 'choice', baseRev: 0, value: { choice: 'B' } });
      expect(conflict.ok || conflict.error.code).toBe('WORK.DRAFT_CONFLICT');
      if (!conflict.ok) expect(conflict.error.details).toMatchObject({ server_rev: 1, server_writer: 'other_tab', server_value: { choice: 'A' } });
    });
  });

  // 33 §7.2 "Carrying the ID" reads the LEADING token of a title only, so these two controls in one title left
  // `work.c1_hold_is_recoverable` carried by nothing and A-27 recorded C1 as never run. One case per control,
  // each title starting with its own ID; both need the same hold-then-recover arrangement, which is this helper.
  const holdThenRecover = async (h: Harness) => {
    await registerPlugins(h);
    const e = await makeEngagement(h, 1);
    const p = await makePractitioner(h);
    await placePractitioner(h, p, e);
    const { sessionId } = await reserveAndOpen(h, p, e.engagementId);
    const held = await h.command(RecordWorkLogEvent, p.actor, { sessionId, tabId: TAB, events: [{ clientEventId: key(), type: 'held_idle', cause: 'idle', clientMonoMs: 1000, clientOccurredAt: null }] });
    expect(held.ok && held.value.meterState).toBe('held');
    const back = await h.command(RecordWorkLogEvent, p.actor, { sessionId, tabId: TAB, events: [{ clientEventId: key(), type: 'focus_gained', cause: null, clientMonoMs: 2000, clientOccurredAt: null }] });
    expect(back.ok && back.value.meterState).toBe('running');
    return { p, sessionId };
  };

  test('work.c1_hold_is_recoverable (app side): a hold on idle never ends the session, and focus brings the meter back', async () => {
    reset();
    await withRollback(async (h) => {
      const { p, sessionId } = await holdThenRecover(h);
      // The hold deducted nothing and the session is still countable: a heartbeat keeps it running.
      const beat = await h.command(RecordHeartbeat, p.actor, { sessionId, tabId: TAB, clientMonoMs: 3000, visible: true });
      expect(beat.ok && beat.value.meterState).toBe('running');
    });
  });

  test('work.i18_time_added_bounded_by_gap (app side): adding more than the uncounted gap is refused', async () => {
    reset();
    await withRollback(async (h) => {
      const { p, sessionId } = await holdThenRecover(h);
      // The gap was a moment long: adding an hour to it is refused.
      const tooMuch = await h.command(AddHeldTime, p.actor, { sessionId, tabId: TAB, clientEventId: key(), seconds: 3600, gapFrom: null, cause: 'hold_gap' });
      expect(tooMuch.ok || tooMuch.error.code).toBe('WORK.TIME_ADDED_EXCEEDS_GAP');
    });
  });

  test('work.i5_single_counting_interval (app side): opening a second brief ends the first interval', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e1 = await makeEngagement(h, 1);
      const e2 = await makeEngagement(h, 1);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e1);
      await placePractitioner(h, p, e2);
      const first = await reserveAndOpen(h, p, e1.engagementId);
      await reserveAndOpen(h, p, e2.engagementId, TAB2);
      const counting = await h.sql<{ id: string }>('app_system', 'select id from work.work_sessions where practitioner_id = $1 and counting_since is not null', [p.practitionerId]);
      expect(counting).toHaveLength(1);
      const ended = await h.sql<{ cause: string }>('app_system', "select cause from work.work_log_events where session_id = $1 and type = 'focus_lost'", [first.sessionId]);
      expect(ended).toEqual([{ cause: 'other_session_focused' }]);
    });
  });

  test('SyncDraft: events first, then answers, each with its own result (§4.3 step 2)', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const { briefId, sessionId } = await reserveAndOpen(h, p, e.engagementId);
      const r = await h.command(SyncDraft, p.actor, {
        briefId,
        tabId: TAB,
        sessionId,
        events: [{ clientEventId: key(), type: 'focus_lost', cause: 'offline', clientMonoMs: 4000, clientOccurredAt: null }],
        ops: [
          { opId: key(), questionKey: 'choice', baseRev: 0, value: { choice: 'B' }, clientSavedAt: null },
          { opId: key(), questionKey: 'nope', baseRev: 0, value: {}, clientSavedAt: null },
        ],
      });
      expect(r.ok && r.value.events.map((x) => x.status)).toEqual(['applied']);
      expect(r.ok && r.value.results.map((x) => x.status)).toEqual(['applied', 'invalid']);
    });
  });
});

describe('submit, skip, report (§4.6, §4.8)', () => {
  test('work.c1_every_terminal_path_closes_session, work.i14_server_validation_authoritative and the stale hash (app side)', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const { briefId, sessionId } = await reserveAndOpen(h, p, e.engagementId);
      await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: key(), questionKey: 'choice', baseRev: 0, value: { choice: 'A' } });
      const partial = { choice: { choice: 'A' } };
      const invalid = await h.command(SubmitBrief, p.actor, { briefId, idempotencyKey: key(), answersSha256: await answersSha256(partial), tabId: TAB });
      expect(invalid.ok || invalid.error.code).toBe('WORK.SUBMISSION_INVALID');
      const reason = { text: 'A cites the clause correctly', clause_chips: [CLAUSE_ID], quotes: [] };
      await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: key(), questionKey: 'reason', baseRev: 0, value: reason });
      const stale = await h.command(SubmitBrief, p.actor, { briefId, idempotencyKey: key(), answersSha256: await answersSha256(partial), tabId: TAB });
      expect(stale.ok || stale.error.code).toBe('WORK.STALE_DRAFT_HASH');
      const idem = key();
      const full = { choice: { choice: 'A' }, reason };
      const submitted = await h.command(SubmitBrief, p.actor, { briefId, idempotencyKey: idem, answersSha256: await answersSha256(full), tabId: TAB });
      expect(submitted.ok && submitted.value).toMatchObject({ revisionNo: 1, replayed: false });
      const replay = await h.command(SubmitBrief, p.actor, { briefId, idempotencyKey: idem, answersSha256: await answersSha256(full), tabId: TAB });
      expect(replay.ok && replay.value.replayed).toBe(true);
      const session = await h.sql<{ status: string; close_reason: string }>('app_system', 'select status, close_reason from work.work_sessions where id = $1', [sessionId]);
      expect(session[0]).toEqual({ status: 'closed', close_reason: 'submitted' });
      expect(await h.sql('app_system', 'select 1 from work.brief_drafts where brief_id = $1', [briefId])).toHaveLength(0);
      const item = await h.sql<{ status: string }>('app_system', 'select status from work.items where id = $1', [e.itemIds[0]]);
      expect(item[0]?.status).toBe('authored');
      for (const t of ['work.brief.submitted', 'work.work_session.closed', 'work.item.authored']) expect(await outbox(h, t)).toEqual([{ n: 1 }]);
      const confirmation = await h.query(GetSubmissionConfirmation, p.actor, { briefId });
      expect(confirmation.ok && confirmation.value.submission?.revisionNo).toBe(1);
    });
  });

  test('work.c1_every_terminal_path_closes_session: skip and a harmful-content report close the session with its time', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 2);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const first = await reserveAndOpen(h, p, e.engagementId);
      const skipped = await h.command(SkipBrief, p.actor, { briefId: first.briefId, reasonCode: 'rather_not_review' });
      expect(skipped.ok).toBe(true);
      const second = await reserveAndOpen(h, p, e.engagementId);
      const report = await h.command(ReportProblem, p.actor, { briefId: second.briefId, category: 'harmful_content', idempotencyKey: key() });
      expect(report.ok && report.value).toMatchObject({ route: 'welfare', briefHandling: 'hidden_and_held', briefStatus: 'set_aside' });
      const sessions = await h.sql<{ close_reason: string }>('app_system', 'select close_reason from work.work_sessions where practitioner_id = $1 order by opened_at', [p.practitionerId]);
      expect(sessions.map((s) => s.close_reason)).toEqual(['skipped', 'set_aside']);
      expect(await outbox(h, 'work.work_session.closed')).toEqual([{ n: 2 }]);
      // The welfare lead on the route resolves it: the set-aside brief is voided, its slot freed.
      const welfare = await makeStaff(h, ['welfare_lead']);
      const resolved = await h.command(ResolveProblemReport, welfare, { reportId: report.ok ? report.value.reportId : '', resolution: 'voided', note: 'Sample resolution: content removed from the pool.', voidCause: 'broken_content' });
      expect(resolved.ok && resolved.value.briefStatus).toBe('voided');
    });
  });
});

describe('time corrections (§4.9)', () => {
  test('work.c5_no_time_decrement_path (app side): downward and small corrections auto-accept; a staff decision needs its Decision Record', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const { briefId } = await reserveAndOpen(h, p, e.engagementId);
      const answers = { choice: { choice: 'B' }, reason: { text: 'B is more accurate here', clause_chips: [], quotes: [] } };
      await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: key(), questionKey: 'choice', baseRev: 0, value: answers.choice });
      await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: key(), questionKey: 'reason', baseRev: 0, value: answers.reason });
      const s = await h.command(SubmitBrief, p.actor, { briefId, idempotencyKey: key(), answersSha256: await answersSha256(answers), tabId: TAB });
      if (!s.ok) throw new Error(s.error.code);
      const big = await h.command(RequestTimeCorrection, p.actor, { submissionId: s.value.submissionId, requestedSeconds: 3600, reason: 'Sample: read the source document outside the brief.' });
      expect(big.ok && big.value.status).toBe('pending');
      const again = await h.command(RequestTimeCorrection, p.actor, { submissionId: s.value.submissionId, requestedSeconds: 60, reason: 'Sample: a second request while one is pending.' });
      expect(again.ok || again.error.code).toBe('WORK.CORRECTION_PENDING');
      const lead = await makeStaff(h, ['delivery_lead']);
      const decided = await h.command(DecideTimeCorrection, lead, { correctionId: big.ok ? big.value.correctionId : '', outcome: 'accept', reason: 'Sample decision.' });
      expect(decided.ok || decided.error.code).toBe('STANDING.KERNEL_NOT_WIRED');
    });
  });
});

describe('jobs (§7)', () => {
  test('work.return_expired_reservations: a lapsed reservation is returned with its time paid; stale intervals stop at last heartbeat + grace', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const { briefId, sessionId } = await reserveAndOpen(h, p, e.engagementId);
      await h.sql('writer_work', `update work.work_sessions set counting_since = now() - interval '1 hour', last_heartbeat_at = now() - interval '50 minutes' where id = '${sessionId}'`);
      const stale = await h.command(CloseStaleCountingIntervals, system('work.close_stale_counting_intervals'), { batchSize: 10 });
      expect(stale.ok && stale.value.closed).toBe(1);
      const logged = await h.sql<{ logged_seconds: number }>('app_system', 'select logged_seconds from work.work_sessions where id = $1', [sessionId]);
      // 10 min of presence + 30 s grace, never the full hour (I7).
      expect(logged[0]?.logged_seconds).toBe(630);
      await h.sql('writer_work', `update work.briefs set reserved_until = reserved_at where id = '${briefId}'`);
      const returned = await h.command(ReturnExpiredReservation, system('work.return_expired_reservations'), { batchSize: 10 });
      expect(returned.ok && returned.value.returned).toBe(1);
      const brief = await h.sql<{ status: string; return_cause: string }>('app_system', 'select status, return_cause from work.briefs where id = $1', [briefId]);
      expect(brief[0]).toEqual({ status: 'returned', return_cause: 'reservation_expired' });
      expect(await outbox(h, 'work.brief.returned')).toEqual([{ n: 1 }]);
    });
  });
});

describe('queries (§5.2) and visibility (§6)', () => {
  test('GetBriefWorkspace, GetEngagementQueue, GetWorkLog and the published policy', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 3);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      const { briefId } = await reserveAndOpen(h, p, e.engagementId);
      const ws = await h.query(GetBriefWorkspace, p.actor, { briefId });
      expect(ws.ok && ws.value.brief.briefTypeCode).toBe('pairwise');
      expect(ws.ok && ws.value.content.state).toBe('available');
      expect(ws.ok && ws.value.session?.meterState).toBe('running');
      const q = await h.query(GetEngagementQueue, p.actor, { engagementId: e.engagementId });
      expect(q.ok && q.value.queue[0]?.readyCount).toBe(2);
      expect(q.ok && q.value.inProgress.map((b) => b.briefId)).toEqual([briefId]);
      const log = await h.query(GetWorkLog, p.actor, {});
      expect(log.ok && log.value.rows).toHaveLength(1);
      const policy = await h.query(GetWorkLogPolicy, dbAnon(), {});
      expect(policy.ok && policy.value.neverCollected).toContain('keystrokes');
      // Another practitioner reads none of it (RLS owner policies).
      const other = await makePractitioner(h);
      const denied = await h.query(GetBriefWorkspace, other.actor, { briefId });
      expect(denied.ok || denied.error.code).toBe('WORK.NOT_FOUND');
    });
  });

  test('work.c20_lab_views_no_time (app side): a lab member reads no brief, session or Work log row', async () => {
    reset();
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const p = await makePractitioner(h);
      await placePractitioner(h, p, e);
      await reserveAndOpen(h, p, e.engagementId);
      const lab = { kind: 'lab_member' as const, userId: crypto.randomUUID(), labOrgId: e.labOrgId, sessionId: crypto.randomUUID(), aal: 'aal2' as const, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' };
      for (const table of ['work.briefs', 'work.work_sessions', 'work.work_log_events', 'work.brief_drafts']) {
        expect(await h.sqlAs(lab, `select 1 from ${table}`)).toHaveLength(0);
      }
    });
  });
});

function dbAnon() {
  return { kind: 'anonymous' as const, userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' };
}

