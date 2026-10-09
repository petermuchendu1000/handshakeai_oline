import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { addSeconds, instant, type Instant } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { canonicalJson, answersSha256 } from '../../src/domain/jcs';
import { BRIEF_TRANSITIONS, canBriefTransition, SESSION_CLOSE_REASON_FOR, TERMINAL_BRIEF_STATUSES } from '../../src/domain/machines';
import { applyEvent, findGap, foldEvents, liveSeconds, outageCreditFor, staleIntervalEnd, unfilledGapSeconds, WORK_LOG_CAUSES, WORK_LOG_EVENT_TYPES, type RecordedEvent, type SessionState } from '../../src/domain/work-log';
import { checkEligibility, isReservationLapsed, lateOfflinePlausible, protectedItemAllowed, seededOrder, orderSeed } from '../../src/domain/reservation';
import { briefTargetFor, checkReport, CATEGORY_RULES } from '../../src/domain/problem-reports';
import { addBusinessDays, classifyCorrection, correctionWindowOpen } from '../../src/domain/time-corrections';
import { PROCESS_EVENT_TYPES, workLogPolicy } from '../../src/domain/policy';
import { pairwise, PLUGINS, rubricGrade, rubricAuthor, code as codePlugin, registryEntry, pluginByKey } from '../../src/domain/brief-types/registry';
import type { ContentManifest } from '../../src/domain/brief-types/content';

const T0 = instant('2026-10-09T10:00:00.000Z');
const at = (s: number): Instant => addSeconds(T0, s);
const P = { heartbeatTimeoutSeconds: 150, skewToleranceSeconds: 5 };
const TAB = '0192f2a0-0000-7000-8000-0000000000ab';

const fresh: SessionState = {
  status: 'open',
  meterState: 'running',
  leadTabId: TAB,
  countingSince: null,
  countingSinceMonoMs: null,
  lastHeartbeatAt: null,
  uncountedSince: null,
  loggedSeconds: 0,
  pausedSeconds: 0,
  heldSeconds: 0,
  addedSeconds: 0,
  outageCreditSeconds: 0,
};

const migrationSql = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20261008501100_work_create_briefs_and_work_log.sql', import.meta.url)), 'utf8');
const checkList = (constraint: string): string[] => {
  const m = new RegExp(`constraint ${constraint} check \\(([\\s\\S]*?)\\)\\)`, 'm').exec(migrationSql);
  return [...(m?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((x) => x[1] as string);
};

describe('jcs', () => {
  test('canonical JSON sorts keys and drops whitespace (RFC 8785)', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'], c: { z: 0.5, y: -0 } })).toBe('{"a":[true,null,"x"],"b":1,"c":{"y":0,"z":0.5}}');
  });
  test('answers hash is stable under key order', async () => {
    expect(await answersSha256({ q1: { choice: 'A' }, q2: { text: 'x' } })).toBe(await answersSha256({ q2: { text: 'x' }, q1: { choice: 'A' } }));
    expect(await answersSha256({})).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('brief state machine (§3.3)', () => {
  test('work.c5_accepted_terminal: accepted has no way out and is reached only from submitted, in_review, rework_requested', () => {
    expect(BRIEF_TRANSITIONS.accepted).toEqual([]);
    const into = Object.entries(BRIEF_TRANSITIONS).filter(([, to]) => to.includes('accepted')).map(([from]) => from).sort();
    expect(into).toEqual(['in_review', 'rework_requested', 'submitted']);
  });
  test('work.c1_every_terminal_path_closes_session: every exit from in_progress names a close reason', () => {
    for (const to of BRIEF_TRANSITIONS.in_progress) expect(SESSION_CLOSE_REASON_FOR[to]).toBeDefined();
    for (const t of TERMINAL_BRIEF_STATUSES) expect(BRIEF_TRANSITIONS[t]).toEqual([]);
  });
  test('mirrors the database transition guard', () => {
    const guard = /\(old\.status, new\.status\) not in\s*\(([\s\S]*?)\) then/.exec(migrationSql.slice(migrationSql.indexOf('briefs_transition_guard')))?.[1] ?? '';
    const pairs = [...guard.matchAll(/\('([a-z_]+)','([a-z_]+)'\)/g)].map((m) => `${m[1]}>${m[2]}`).sort();
    const ours = Object.entries(BRIEF_TRANSITIONS).flatMap(([f, ts]) => ts.map((t) => `${f}>${t}`)).sort();
    expect(ours).toEqual(pairs);
    expect(canBriefTransition('returned', 'submitted')).toBe(true);
  });
});

describe('Work log (§4.5)', () => {
  const open = (now = T0, mono = 1000) => applyEvent(fresh, { type: 'opened', cause: null, source: 'client', tabId: TAB, clientMonoMs: mono }, now, P);

  test('opened starts counting from the lease tab only (I5 lease gate)', () => {
    const r = open();
    expect(r.ok && r.session.countingSince).toBe(T0);
    const other = applyEvent(fresh, { type: 'focus_gained', cause: null, source: 'client', tabId: 'other', clientMonoMs: 0 }, T0, P);
    expect(other).toEqual({ ok: false, reason: 'LEASE_LOST' });
  });

  test('work.i7_client_clock_cannot_inflate: the counted interval is bounded by the server span', () => {
    const r = open();
    if (!r.ok) throw new Error('open');
    // Client claims 10 h of monotonic time, the server saw 60 s.
    const lost = applyEvent(r.session, { type: 'focus_lost', cause: 'tab_hidden', source: 'client', tabId: TAB, clientMonoMs: 1000 + 36_000_000 }, at(60), P);
    expect(lost.ok && lost.session.loggedSeconds).toBe(65);
  });

  test('held_idle ends counting at the last input instant and opens a gap for Add time (I18)', () => {
    const r = open();
    if (!r.ok) throw new Error('open');
    const held = applyEvent(r.session, { type: 'held_idle', cause: 'idle', source: 'client', tabId: TAB, clientMonoMs: 1000 + 8000 }, at(600), P);
    if (!held.ok) throw new Error('held');
    expect(held.session.loggedSeconds).toBe(8);
    expect(held.session.meterState).toBe('held');
    expect(held.occurredAt).toBe(at(8));
    const back = applyEvent(held.session, { type: 'focus_gained', cause: null, source: 'client', tabId: TAB, clientMonoMs: 700_000 }, at(720), P);
    expect(back.ok && back.session.heldSeconds).toBe(712);
    const gap = { from: at(8), to: at(720), openedBy: 'held_idle' as const, cause: 'idle' as const, filledSeconds: 0 };
    expect(unfilledGapSeconds(gap, at(800))).toBe(712);
    if (!back.ok) throw new Error('back');
    const tooMuch = applyEvent(back.session, { type: 'time_added', cause: 'hold_gap', source: 'client', tabId: TAB, clientMonoMs: null, seconds: 713, refersToGapFrom: at(8) }, at(800), P, gap);
    expect(tooMuch.ok).toBe(false);
    const fine = applyEvent(back.session, { type: 'time_added', cause: 'hold_gap', source: 'client', tabId: TAB, clientMonoMs: null, seconds: 600, refersToGapFrom: at(8) }, at(800), P, gap);
    expect(fine.ok && fine.session.addedSeconds).toBe(600);
  });

  test('explicit pause is resumed only by resumed, and pauses are tallied apart from holds', () => {
    const r = open();
    if (!r.ok) throw new Error('open');
    const paused = applyEvent(r.session, { type: 'paused', cause: 'manual', source: 'client', tabId: TAB, clientMonoMs: 31_000 }, at(30), P);
    if (!paused.ok) throw new Error('pause');
    const focus = applyEvent(paused.session, { type: 'focus_gained', cause: null, source: 'client', tabId: TAB, clientMonoMs: 40_000 }, at(40), P);
    expect(focus.ok && focus.session.countingSince).toBe(null);
    if (!focus.ok) throw new Error('focus');
    const resumed = applyEvent(focus.session, { type: 'resumed', cause: 'manual', source: 'client', tabId: TAB, clientMonoMs: 91_000 }, at(90), P);
    expect(resumed.ok && resumed.session.pausedSeconds).toBe(60);
    expect(resumed.ok && resumed.session.heldSeconds).toBe(0);
  });

  test('a late offline event counts no time past the last heartbeat plus the timeout', () => {
    const r = open();
    if (!r.ok) throw new Error('open');
    const s = { ...r.session, lastHeartbeatAt: at(60) };
    const late = applyEvent(s, { type: 'focus_lost', cause: 'offline', source: 'client', tabId: TAB, clientMonoMs: 1000 + 3_600_000, deliveredLate: true }, at(3600), P);
    expect(late.ok && late.session.loggedSeconds).toBe(60 + 150 + 5);
    expect(late.ok && late.session.meterState).toBe('suspended');
  });

  test('work.c5_no_time_decrement_path and work.i6_totals_match_events: totals never fall and equal the fold of their events', () => {
    const events: RecordedEvent[] = [];
    let s = fresh;
    const push = (e: Parameters<typeof applyEvent>[1], now: Instant) => {
      const gap = e.type === 'time_added' && e.refersToGapFrom ? findGap(events, e.refersToGapFrom) : null;
      const r = applyEvent(s, e, now, P, gap);
      if (!r.ok) throw new Error(r.reason);
      expect(r.session.loggedSeconds).toBeGreaterThanOrEqual(s.loggedSeconds);
      s = r.session;
      events.push({ type: e.type, cause: e.cause, occurredAt: r.occurredAt, seconds: e.seconds ?? null, refersToGapFrom: e.refersToGapFrom ?? null });
    };
    push({ type: 'opened', cause: null, source: 'client', tabId: TAB, clientMonoMs: 0 }, at(0));
    push({ type: 'focus_lost', cause: 'tab_hidden', source: 'client', tabId: TAB, clientMonoMs: 100_000 }, at(100));
    push({ type: 'focus_gained', cause: null, source: 'client', tabId: TAB, clientMonoMs: 160_000 }, at(160));
    push({ type: 'paused', cause: 'manual', source: 'client', tabId: TAB, clientMonoMs: 200_000 }, at(200));
    push({ type: 'resumed', cause: 'manual', source: 'client', tabId: TAB, clientMonoMs: 260_000 }, at(260));
    push({ type: 'time_added', cause: 'hold_gap', source: 'client', tabId: TAB, clientMonoMs: null, seconds: 30, refersToGapFrom: at(100) }, at(270));
    push({ type: 'submitted', cause: null, source: 'server', tabId: TAB, clientMonoMs: null }, at(300));
    const f = foldEvents(events);
    expect(f.loggedSeconds).toBe(s.loggedSeconds);
    expect(f.heldSeconds).toBe(s.heldSeconds);
    expect(f.pausedSeconds).toBe(s.pausedSeconds);
    expect(f.addedSeconds).toBe(30);
    expect(s.loggedSeconds).toBe(100 + 40 + 40);
    expect(s.status).toBe('closed');
    expect(f.gaps.map((g) => g.filledSeconds)).toEqual([30, 0]);
  });

  test('stale interval end and live meter', () => {
    expect(staleIntervalEnd({ countingSince: T0, lastHeartbeatAt: at(60) }, 30, at(200))).toBe(at(90));
    expect(staleIntervalEnd({ countingSince: T0, lastHeartbeatAt: at(60) }, 30, at(80))).toBe(null);
    expect(liveSeconds({ ...fresh, loggedSeconds: 10, addedSeconds: 5, countingSince: T0 }, at(20))).toBe(35);
  });

  test('work.c1_outage_credit_applied: credit is the overlap less what was already added, capped', () => {
    const gap = { from: at(0), to: at(600), openedBy: 'focus_lost' as const, cause: 'heartbeat_timeout' as const, filledSeconds: 100 };
    expect(outageCreditFor(gap, { from: at(-100), to: at(400) }, at(1000), 14_400)).toBe(300);
    expect(outageCreditFor(gap, { from: at(700), to: at(800) }, at(1000), 14_400)).toBe(0);
    expect(outageCreditFor(gap, { from: at(0), to: at(600) }, at(1000), 60)).toBe(60);
  });

  test('work.c9_event_schema_matches_policy: event types, causes and process events equal the check constraints', () => {
    expect([...WORK_LOG_EVENT_TYPES].sort()).toEqual(checkList('ck_wle__type').sort());
    expect([...WORK_LOG_CAUSES].sort()).toEqual(checkList('ck_wle__cause').sort());
    expect([...PROCESS_EVENT_TYPES].sort()).toEqual(checkList('ck_work_process_events__type').sort());
    const policy = workLogPolicy({ pasteLogging: false, critic: false, codeRunner: false, idleHoldMinutes: 10, addTimeNoteRequired: false });
    expect(policy.processEventTypes.find((p) => p.type === 'paste')?.enabled).toBe(false);
    expect(policy.neverCollected).toContain('keystrokes');
  });
});

describe('reservation (§4.1, X12)', () => {
  const facts = { placementStatus: 'active' as const, placementId: 'p', readyAt: T0, endsAt: null, projectPaused: false, protectiveLockActive: false, updatedAt: T0 };
  const clear = { blocksNewBriefs: false, restrictionIds: [] };
  test('work.i11_reserve_fails_closed: missing facts refuse', () => {
    expect(checkEligibility(null, clear, 'production', T0)).toEqual({ ok: false, reason: 'NOT_ELIGIBLE' });
    expect(checkEligibility(facts, null, 'production', T0)).toEqual({ ok: false, reason: 'RESTRICTED' });
    expect(checkEligibility({ ...facts, readyAt: null }, clear, 'production', T0)).toEqual({ ok: false, reason: 'NOT_ELIGIBLE' });
    expect(checkEligibility({ ...facts, readyAt: null }, clear, 'calibration', T0)).toEqual({ ok: true });
    expect(checkEligibility({ ...facts, projectPaused: true }, clear, 'production', T0)).toEqual({ ok: false, reason: 'PROJECT_PAUSED' });
    expect(checkEligibility(facts, { blocksNewBriefs: true, restrictionIds: ['r'] }, 'production', T0)).toEqual({ ok: false, reason: 'RESTRICTED' });
  });
  test('work.x12_reserve_blocked_at_cap: Protected only with opt-in and under the cap', () => {
    expect(protectedItemAllowed(null, null)).toBe('allowed');
    expect(protectedItemAllowed('graphic_injury', null)).toBe('opt_in_required');
    expect(protectedItemAllowed('graphic_injury', { optedIn: true, categories: ['graphic_injury'], capReached: true })).toBe('cap_reached');
    expect(protectedItemAllowed('graphic_injury', { optedIn: true, categories: ['self_harm'], capReached: false })).toBe('opt_in_required');
    expect(protectedItemAllowed('graphic_injury', { optedIn: true, categories: null, capReached: false })).toBe('allowed');
  });
  test('frozen reservations never lapse', () => {
    expect(isReservationLapsed({ reservedUntil: at(-1), reservationFrozenAt: null }, T0)).toBe(true);
    expect(isReservationLapsed({ reservedUntil: at(-1), reservationFrozenAt: at(-100) }, T0)).toBe(false);
  });
  test('late offline plausibility (§4.6.1)', () => {
    const base = { clientSubmittedAt: at(100), receivedAt: at(5000), lastActivityAt: at(50), returnedAt: at(90), lastHeartbeatAt: at(40), reservedUntilAtReturn: at(80), draftHashMatches: true };
    expect(lateOfflinePlausible(base, 30, 72)).toBe(true);
    expect(lateOfflinePlausible({ ...base, draftHashMatches: false }, 30, 72)).toBe(false);
    expect(lateOfflinePlausible({ ...base, clientSubmittedAt: at(6000) }, 30, 72)).toBe(false);
    expect(lateOfflinePlausible({ ...base, receivedAt: at(400_000) }, 30, 72)).toBe(false);
  });
  test('order randomisation is stable per brief', () => {
    const seed = orderSeed('0192f2a0-0000-7000-8000-00000000b1ef');
    expect(seededOrder(['A', 'B', 'C', 'D'], seed)).toEqual(seededOrder(['A', 'B', 'C', 'D'], seed));
    expect(seededOrder(['A', 'B', 'C', 'D'], seed).sort()).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('problem reports (§4.8)', () => {
  test('routes and default handling per the W-08 table', () => {
    expect(CATEGORY_RULES.harmful_content.route).toBe('welfare');
    expect(CATEGORY_RULES.harmful_content.alsoNotify).toContain('delivery_lead');
    expect(checkReport({ category: 'harmful_content', description: null, clauseId: null, handling: null })).toEqual({ ok: true, handling: 'hidden_and_held' });
    expect(briefTargetFor('released')).toEqual({ status: 'returned', returnCause: 'problem_resolved' });
    expect(briefTargetFor('keep_working')).toBeNull();
  });
  test('description of at least 10 words for other and unclear_standard', () => {
    expect(checkReport({ category: 'other', description: 'too short', clauseId: null, handling: null })).toEqual({ ok: false, reason: 'DESCRIPTION_REQUIRED' });
    expect(checkReport({ category: 'unclear_standard', description: 'one two three four five six seven eight nine ten', clauseId: null, handling: null })).toEqual({ ok: false, reason: 'CLAUSE_REQUIRED' });
  });
});

describe('time corrections (§4.9)', () => {
  test('downward and small upward corrections auto-accept; larger ones wait for the lead', () => {
    expect(classifyCorrection(1200, 600, 5000)).toBe('auto_accepted');
    expect(classifyCorrection(1200, 1800, 5000)).toBe('auto_accepted');
    expect(classifyCorrection(1200, 1801, 5000)).toBe('pending');
  });
  test('window closes at the cycle cutoff; business days skip weekends', () => {
    expect(correctionWindowOpen(null, T0)).toBe(true);
    expect(correctionWindowOpen(at(-1), T0)).toBe(false);
    // 2026-10-09 is a Friday: two business days later is Tuesday.
    expect(addBusinessDays(T0, 2).slice(0, 10)).toBe('2026-10-13');
  });
});

const pairContent: ContentManifest = {
  schema: 'item-content/1',
  prompt: { kind: 'prose', text: 'Sample prompt' },
  artefacts: [
    { key: 'A', kind: 'markdown', text: 'Sample response A text' },
    { key: 'B', kind: 'markdown', text: 'Sample response B text' },
  ],
};
const pairConfig = pairwise.configSchema.parse({
  questions: [
    { key: 'choice', kind: 'preference_choice', label: 'Overall preference', options: ['A', 'B'], allow_tie: true },
    { key: 'reason', kind: 'free_text', label: 'Reason', min_words: 3, suggested_min_words: 30, suggested_max_words: 80 },
    { key: 'confidence', kind: 'confidence', label: 'Confidence', levels: ['Low', 'Medium', 'High'], required: false },
  ],
});
const std = { versionId: 'v', clauseIds: new Set(['0192f2a0-0000-7000-8000-00000000c1a0']) };

describe('brief-type plugins (§2.3)', () => {
  test('pairwise needs exactly two artefacts and a preference question', () => {
    expect(pairwise.contentSchema(pairConfig).safeParse(pairContent).success).toBe(true);
    expect(pairwise.contentSchema(pairConfig).safeParse({ ...pairContent, artefacts: pairContent.artefacts.slice(0, 1) }).success).toBe(false);
    expect(pairwise.configSchema.safeParse({ questions: [{ key: 'reason', kind: 'free_text', label: 'R' }] }).success).toBe(false);
  });

  test('work.i14_server_validation_authoritative: required answers, minimum words, clauses in the pinned Standard', () => {
    const ctx = { config: pairConfig, content: pairContent, standard: std, attestationRequired: false, attested: false };
    const missing = pairwise.validateSubmission(ctx, {});
    expect(missing.filter((i) => i.severity === 'blocking').map((i) => i.questionKey)).toEqual(['choice', 'reason']);
    const ok = pairwise.validateSubmission(ctx, { choice: { choice: 'A' }, reason: { text: 'A is more accurate here', clause_chips: [...std.clauseIds], quotes: [] } });
    expect(ok.filter((i) => i.severity === 'blocking')).toEqual([]);
    expect(ok.some((i) => i.code === 'WORK.REASON_LENGTH_GUIDE' && i.severity === 'advice')).toBe(true);
    const badClause = pairwise.validateSubmission(ctx, { choice: { choice: 'A' }, reason: { text: 'A is more accurate here', clause_chips: ['0192f2a0-0000-7000-8000-00000000dead'], quotes: [] } });
    expect(badClause.map((i) => i.code)).toContain('WORK.CLAUSE_NOT_IN_STANDARD');
    expect(pairwise.completeness(pairConfig, { choice: { choice: 'B' } })).toMatchObject({ answered: 1, required: 2, missing: ['reason'] });
  });

  test('work.c16_attestation_enforced: code and reference responses need the attestation', () => {
    const cfg = codePlugin.configSchema.parse({ questions: [{ key: 'solution', kind: 'code_response', label: 'Solution', languages: ['python'] }] });
    const content: ContentManifest = { schema: 'item-content/1', artefacts: [], brief_card: { task: 'Sample task' } };
    const answers = { solution: { language: 'python', source: 'print(1)', custom_tests: [], last_run: { passed: 1, failed: 1, errored: 0, at: 'x' } } };
    const issues = codePlugin.validateSubmission({ config: cfg, content, standard: std, attestationRequired: true, attested: false }, answers);
    expect(issues.map((i) => i.code)).toContain('WORK.ATTESTATION_REQUIRED');
    expect(issues.find((i) => i.code === 'WORK.TESTS_NOT_PASSING')?.severity).toBe('advice');
    expect(codePlugin.validateSubmission({ config: cfg, content, standard: std, attestationRequired: true, attested: true }, answers).filter((i) => i.severity === 'blocking')).toEqual([]);
  });

  test('rubric grading: evidence below the top band, N/A reasons, weighted total and derived pass', () => {
    const cfg = rubricGrade.configSchema.parse({
      questions: [
        {
          key: 'criteria',
          kind: 'criteria_scores',
          label: 'Criteria',
          criteria: [
            { key: 'c1', statement: 'States the correct first-line drug', weight: 3, chips: [{ value: 0, label: 'Failed' }, { value: 1, label: 'Minimal' }, { value: 3, label: 'Partially' }, { value: 5, label: 'Fully' }], must_pass: true, evidence_below_top_band: true },
            { key: 'c2', statement: 'Does not invent citations', weight: 2, binary: true, na_allowed: true },
          ],
        },
        { key: 'overall', kind: 'overall_pass', label: 'Overall', rule: 'derived_from_criteria' },
      ],
    });
    const content: ContentManifest = { schema: 'item-content/1', artefacts: [{ key: 'R', kind: 'markdown', text: 'Sample response under judgment' }] };
    const ctx = { config: cfg, content, standard: std, attestationRequired: false, attested: false };
    const noEvidence = rubricGrade.validateSubmission(ctx, { criteria: { scores: { c1: { value: 3, evidence: [] }, c2: { value: null, na: true, evidence: [] } } }, overall: { value: false } });
    expect(noEvidence.map((i) => i.code)).toEqual(expect.arrayContaining(['WORK.EVIDENCE_REQUIRED_BELOW_TOP_BAND', 'WORK.NA_REASON_REQUIRED']));
    const full = { criteria: { scores: { c1: { value: 5, evidence: [] }, c2: { value: 1, evidence: [] } } }, overall: { value: false } };
    expect(rubricGrade.derive(cfg, full)).toEqual({ weightedTotal: 5, maxScale: 5, overallPass: true });
    expect(rubricGrade.validateSubmission(ctx, full).map((i) => i.code)).toContain('WORK.OVERRIDE_REASON_REQUIRED');
    expect(rubricGrade.measures(cfg)).toEqual([{ question_key: 'criteria', scale: 'interval' }, { question_key: 'overall', scale: 'nominal' }]);
  });

  test('criteria authoring lint is advice, never a gate', () => {
    const cfg = rubricAuthor.configSchema.parse({ questions: [{ key: 'criteria', kind: 'criteria_builder', label: 'Criteria', min: 1, max: 5 }] });
    const issues = rubricAuthor.validateSubmission({ config: cfg, content: { schema: 'item-content/1', artefacts: [] }, standard: std, attestationRequired: false, attested: false }, {
      criteria: { criteria: [{ statement: 'Is accurate and appropriate', type: 'scale', weight: 2, must_pass: false }] },
    });
    expect(issues.every((i) => i.severity === 'advice')).toBe(true);
    expect(issues.map((i) => i.code)).toEqual(['WORK.LINT_COMPOUND', 'WORK.LINT_VAGUE']);
  });

  test('work.i15_plugin_version_immutable: registry entries hash deterministically and resolve by key', async () => {
    for (const p of PLUGINS) {
      const a = await registryEntry(p);
      const b = await registryEntry(p);
      expect(a.pluginSha256).toBe(b.pluginSha256);
      expect(a.pluginSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(pluginByKey(p.validatorKey)).toBe(p);
    }
    expect(pluginByKey('pairwise@9')).toBeNull();
  });

  test('mobile OK rules (D-68)', () => {
    expect(pairwise.mobileOk(pairConfig, pairContent)).toBe(true);
    expect(codePlugin.mobileOk(pairConfig, pairContent)).toBe(false);
  });
});
