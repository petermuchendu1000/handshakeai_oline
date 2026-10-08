import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineEvent, domainEventSchema, prepareEvent, subscribe } from '../src/index';
import { CORRELATION, staffActor } from './helpers';

const statementPublished = defineEvent({
  type: 'pay.statement.published',
  orderingKey: 'statement_id',
  payload: z.object({ statement_id: z.string(), scheduled_pay_on: z.string() }).loose(),
});

const ctx = { emittingModule: 'pay' as const, actor: staffActor, eventId: '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e99', occurredAt: '2026-10-16T09:12:03.120Z' as never, release: '3f2c1ab' };

describe('event descriptors and envelopes (00 §9)', () => {
  test('defineEvent derives producer and aggregate from the name and rejects bad names', () => {
    expect(statementPublished.producer).toBe('pay');
    expect(statementPublished.aggregate).toBe('statement');
    expect(statementPublished.pii).toBe('pseudonymous');
    expect(() => defineEvent({ type: 'pay.statement', orderingKey: null, payload: z.object({}) })).toThrow();
    expect(() => defineEvent({ type: 'nope.statement.published', orderingKey: null, payload: z.object({}) })).toThrow();
  });

  test('prepareEvent builds the 00 §9.1 envelope', () => {
    const prepared = prepareEvent(statementPublished, { statement_id: 's1', scheduled_pay_on: '2026-10-23' }, { aggregateId: 's1', subjectPractitionerId: 'p1' }, ctx);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const envelope = { ...prepared.value, aggregate: { ...prepared.value.aggregate, seq: 1 } };
    expect(domainEventSchema.safeParse(envelope).success).toBe(true);
    expect(envelope.correlation_id).toBe(CORRELATION);
    expect(envelope.producer).toEqual({ module: 'pay', release: '3f2c1ab' });
    expect(envelope.actor).toEqual({ kind: 'staff', id: staffActor.userId });
  });

  test('payloads are validated and producers are fenced (events_schema_matches_producer)', () => {
    const bad = prepareEvent(statementPublished, { statement_id: 1 }, { aggregateId: 's1' }, ctx);
    expect(!bad.ok && bad.error.code).toBe('PAY.EVENT_PAYLOAD_INVALID');
    const wrong = prepareEvent(statementPublished, { statement_id: 's', scheduled_pay_on: 'x' }, { aggregateId: 's1' }, { ...ctx, emittingModule: 'labs' });
    expect(!wrong.ok && wrong.error.code).toBe('LABS.EVENT_PRODUCER_MISMATCH');
  });

  test('subscribers declare a published version and at most 10 attempts', () => {
    expect(() => subscribe(statementPublished, 'comms.notify_from_catalogue', { version: 2, ordered: true }, async () => ({ ok: true, value: undefined }))).toThrow();
    expect(() => subscribe(statementPublished, 'pay.render', { version: 1, ordered: true, maxAttempts: 11 }, async () => ({ ok: true, value: undefined }))).toThrow();
    expect(subscribe(statementPublished, 'pay.render', { version: 1, ordered: true }, async () => ({ ok: true, value: undefined })).consumer).toBe('pay.render');
  });
});
