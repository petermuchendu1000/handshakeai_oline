/**
 * The three things other modules reported as blocking (26 §4.5, §3.7, §4.8), proved against Postgres.
 */
import { afterAll, expect, test } from 'vitest';
import { ComputeDueAt, GetSlaDefinition, PreviewDueAt } from '@pantheons/contracts/platform';
import { dbActors, withRollback, closeDb } from './harness';
import { ActivateSlaDefinition } from '../../src/commands/clocks';
import { SetConfigParameter } from '../../src/commands/config';

afterAll(closeDb);

const anon = dbActors.anonymous();
const staff = (roles: readonly ('data_owner' | 'security_admin')[]) =>
  dbActors.staff({ userId: crypto.randomUUID(), sessionId: crypto.randomUUID(), correlationId: crypto.randomUUID() }, roles);

/*
 * A harness staff actor carries roles in its claims but NO real grant row in 10's tables, so `app.staff_can`
 * answers false for it and every staff-scoped select policy returns nothing. That is the policies working, not a
 * defect: a staff session without a grant must see nothing. It does mean this harness cannot exercise a command
 * whose own reads go through a staff policy — `@pantheons/testing/db` has no IAM grant fixture for modules other
 * than 10. Where a command also admits the system actor, the test uses that; where it does not (ApproveChange is
 * deliberately two humans), the test asserts the half it can and the staff half stays covered by pgTAP.
 */
const systemActorFor = (job: `platform.${string}`) => dbActors.system(job);

test('platform.business_days_are_holiday_aware: the reader 17 Pay was missing', async () => {
  await withRollback(async (h) => {
    // Thu 24 Dec 2026 + 2 business days skips Christmas Day and the Boxing Day substitute (28 Dec), so the two
    // business days are Tue 29 and Wed 30 and the deadline is the END of Wed 30 — which `add_business_time`
    // returns as the exclusive boundary, 31 Dec 00:00 London (the convention platform/business_calendars
    // already asserts). A weekday-only count, which is what 17 Pay had to do in its own domain, would answer
    // Mon 28 Dec: two whole days earlier than the promise.
    const due = await h.query(ComputeDueAt, anon, {
      calendarCode: 'GB-ENG',
      from: '2026-12-24T10:00:00.000Z',
      amount: 2,
      unit: 'business_days',
    });
    expect(due.ok, JSON.stringify(due)).toBe(true);
    if (!due.ok) return;
    expect(due.value.dueAt.slice(0, 10)).toBe('2026-12-31');
    expect(due.value.timeZone).toBe('Europe/London');
  });
});

test('platform.compute_due_at_fails_closed_on_an_unknown_calendar', async () => {
  await withRollback(async (h) => {
    const due = await h.query(ComputeDueAt, anon, { calendarCode: 'XX-NONE', from: '2026-12-24T10:00:00.000Z', amount: 2, unit: 'business_days' });
    expect(due.ok).toBe(false);
    if (!due.ok) expect(due.error.code).toBe('PLATFORM.CALENDAR_INCOMPLETE');
  });
});

test('platform.preview_due_at_matches_the_clock: a page promises the date the clock would keep (35 R-137)', async () => {
  await withRollback(async (h) => {
    const preview = await h.query(PreviewDueAt, anon, { clockCode: 'SLA-TS-TRIAGE', at: '2026-12-24T10:00:00.000Z' });
    expect(preview.ok, JSON.stringify(preview)).toBe(true);
    if (!preview.ok) return;
    const direct = await h.query(ComputeDueAt, anon, {
      calendarCode: preview.value.calendarCode,
      from: '2026-12-24T10:00:00.000Z',
      amount: preview.value.targetValue,
      unit: preview.value.targetUnit,
    });
    expect(direct.ok).toBe(true);
    if (direct.ok) expect(preview.value.dueAt).toBe(direct.value.dueAt);
  });
});

test('platform.c_linked_clock_needs_a_signoff_to_activate: the A-27 gate is real (26 §3.7)', async () => {
  await withRollback(async (h) => {
    const draft = await h.sql<{ id: string }>('app_system', "select id from platform.sla_definitions where clock_code = 'SLA-HOLD-REVIEW'");
    const definitionId = draft[0]?.id as string;
    expect(definitionId, 'SLA-HOLD-REVIEW is seeded').toBeDefined();

    // ActivateSlaDefinition admits the system actor (migration seeds activate definitions), and
    // `platform.sla_definition_by_id` admits `app.is_system()`, so the gate itself is exercised here.
    const withoutSignoff = await h.command(ActivateSlaDefinition, systemActorFor('platform.activate_sla'), { definitionId, signoffRef: null, reason: 'activate without a sign-off' });
    expect(withoutSignoff.ok).toBe(false);
    if (!withoutSignoff.ok) expect(withoutSignoff.error.code).toBe('PLATFORM.SIGNOFF_REQUIRED');

    // Still draft, so platform.start_clock still refuses it: the gate is not advisory.
    const stillDraft = await h.query(GetSlaDefinition, anon, { clockCode: 'SLA-HOLD-REVIEW' });
    expect(stillDraft.ok).toBe(true);
    if (stillDraft.ok) expect(stillDraft.value).toBeNull();

    const withSignoff = await h.command(ActivateSlaDefinition, systemActorFor('platform.activate_sla'), { definitionId, signoffRef: 'SGN-INT-TEST', reason: 'activate with the ops sign-off' });
    expect(withSignoff.ok, JSON.stringify(withSignoff)).toBe(true);
    if (!withSignoff.ok) return;
    expect(withSignoff.value.clockCode).toBe('SLA-HOLD-REVIEW');
    const active = await h.query(GetSlaDefinition, anon, { clockCode: 'SLA-HOLD-REVIEW' });
    expect(active.ok && active.value?.status).toBe('active');
  });
});

test('platform.two_person_parameter_change: a two-person parameter proposes instead of applying (26 §4.8)', async () => {
  await withRollback(async (h) => {
    // Make one parameter two-person, as the commitment-adjacent ones are.
    await h.sql('writer_platform', "update platform.config_parameters set requires_two_person = true where key = 'platform.retention_max_lag_days'");

    // A two-person change is two PEOPLE, so a system actor cannot open one: `change_proposals.proposed_by_user_id`
    // is NOT NULL precisely so a proposal always names who made it. Before the guard this insert died with
    // sqlstate 23502 and the caller saw PLATFORM.INTERNAL, which tells an operator nothing.
    const byJob = await h.command(SetConfigParameter, systemActorFor('platform.propose_config'), { key: 'platform.retention_max_lag_days', value: 5, reason: 'a job tries to open a two-person change' });
    expect(byJob.ok).toBe(false);
    if (!byJob.ok) expect(byJob.error.code).toBe('PLATFORM.TWO_PERSON_REQUIRED');

    const proposer = staff(['data_owner']);
    const proposed = await h.command(SetConfigParameter, proposer, { key: 'platform.retention_max_lag_days', value: 5, reason: 'tighten the retention lag' });
    expect(proposed.ok, JSON.stringify(proposed)).toBe(true);
    if (!proposed.ok) return;
    expect(proposed.value.outcome).toBe('proposed');
    expect(proposed.value.proposalId).not.toBeNull();

    // The value has not moved: a proposal changes nothing until a second person approves it.
    const unchanged = await h.sql<{ value: number }>('app_system', "select (value #>> '{}')::int as value from platform.config_parameter_versions v join platform.config_parameters p on p.id = v.parameter_id where p.key = 'platform.retention_max_lag_days' order by version_no desc limit 1");
    expect(Number(unchanged[0]?.value)).toBe(7);

    // The proposal is pending, names the person who made it, and names the base version it was made against, so
    // an approval cannot silently overwrite a change made in between.
    const row = await h.sql<{ status: string; base_version_no: number; proposed_by_user_id: string }>(
      'app_system',
      "select status, base_version_no, proposed_by_user_id from platform.change_proposals where target_key = 'platform.retention_max_lag_days' order by created_at desc limit 1",
    );
    expect(row[0]?.status).toBe('pending');
    expect(Number(row[0]?.base_version_no)).toBe(1);
    expect(row[0]?.proposed_by_user_id).toBe(proposer.userId);

    // `ApproveChange` reads `change_proposals` through the staff select policy, which needs a real `config:read`
    // grant in 10's tables; the platform harness has no IAM fixtures (see the note at the top of this file), so
    // the approval half is covered by `platform/change_proposals.test.sql` and the self-approval guard, which is
    // a pure comparison in the command, by the unit tests.
  });
});

test('platform.c_prefixed_key_rejected: a commitment parameter never changes here (26 §4.8 item 1)', async () => {
  await withRollback(async (h) => {
    const refused = await h.command(SetConfigParameter, staff(['data_owner']), { key: 'C5.hold_review_sla_business_days', value: 5, reason: 'try to set a commitment parameter' });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe('PLATFORM.COMMITMENT_PARAMETER_IN_25');
  });
});
