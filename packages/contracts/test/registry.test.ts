import { SCHEMAS } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { allEvents, eventRegistry, eventsBySchema } from '../src/index';
import { RecordDecision } from '../src/standing';
import { StartClock } from '../src/platform';

describe('event registry (31 §3, ADR-0022)', () => {
  test('one descriptor per registry row, unique by type and version', () => {
    expect(allEvents.length).toBe(365);
    expect(eventRegistry.size).toBe(allEvents.length);
  });

  test('every schema has a sub-path and only emits its own events (events_schema_matches_producer)', () => {
    expect(Object.keys(eventsBySchema).sort()).toEqual([...SCHEMAS].sort());
    for (const [schema, events] of Object.entries(eventsBySchema)) {
      for (const e of events) expect(e.producer).toBe(schema);
    }
  });

  test('names follow <schema>.<aggregate>.<verb> and payload privacy is none or pseudonymous (00 §9.1)', () => {
    for (const e of allEvents) {
      expect(e.type).toMatch(/^[a-z_]+\.[a-z_]+\.[a-z_]+$/);
      expect(['none', 'pseudonymous']).toContain(e.pii);
      expect(e.version).toBeGreaterThanOrEqual(1);
    }
  });

  test('payloads the documents leave unspecified are open objects', () => {
    for (const e of allEvents.filter((x) => !x.payloadSpecified)) expect(e.payload.safeParse({ extra_fact: 1 }).success).toBe(true);
  });

  test('specified payloads keep undocumented extra keys (documents list key fields only, 31 §2.1)', () => {
    const parsed = eventsBySchema.iam.find((e) => e.type === 'iam.mfa_factor.removed')?.payload.safeParse({ user_id: '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55', reason: 'user', extra_fact: 1 });
    expect(parsed?.success && (parsed.data as Record<string, unknown>)['extra_fact']).toBe(1);
  });

  test('the urgent events named by 26 §4.1 step 2 nudge the relay', () => {
    const urgent = allEvents.filter((e) => e.isUrgent).map((e) => e.type).sort();
    expect(urgent).toEqual(['iam.user.created', 'pay.payout.failed', 'standing.restriction.imposed']);
  });
});

describe('kernel command descriptors (33 §2.4 step 5)', () => {
  test('RecordDecision takes 18 §5.1 input and is a kernel command', () => {
    expect(RecordDecision.kernel).toBe(true);
    expect(RecordDecision.module).toBe('standing');
    expect(
      RecordDecision.input.safeParse({ action: 'ENG-END/notice', reasonCode: 'ENG-END/project_complete', reasoning: 'The project completed.', subject: { type: 'placement', id: 'x' }, commitments: ['C2'] }).success,
    ).toBe(true);
  });

  test('StartClock requires a catalogued clock code shape', () => {
    expect(StartClock.input.safeParse({ clockCode: 'SLA-APPEAL', subjectType: 'appeal', subjectId: 'a', calendarContext: {} }).success).toBe(true);
    expect(StartClock.input.safeParse({ clockCode: 'appeal', subjectType: 'appeal', subjectId: 'a', calendarContext: {} }).success).toBe(false);
  });
});
