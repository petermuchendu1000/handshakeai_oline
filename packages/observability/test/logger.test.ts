import fc from 'fast-check';
import { formatTypedId, kernelError } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { createErrorReporter, createLogger, resolveCorrelationId, sanitiseFields, scrubSentryEvent, sentryTraceHeader, traceIdFor, type ErrorReport, type LogLine } from '../src/index';

const C = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55';

function capture(): { lines: LogLine[]; sink: { write(level: string, line: LogLine): void } } {
  const lines: LogLine[] = [];
  return { lines, sink: { write: (_level, line) => lines.push(line) } };
}

describe('logger (33 §8.2)', () => {
  test('writes one JSON-ready line with service, env, release and typed fields', () => {
    const { lines, sink } = capture();
    const log = createLogger({ service: 'web', environment: 'production', release: '3f2c1ab', sink, now: () => '2026-10-16T09:12:03.120Z' }).with({ correlation_id: C });
    log.info('command.completed', { command: 'pay.ApprovePayRun', outcome: 'ok', duration_ms: 42, actor_id: formatTypedId('usr', C), route: '/pay/runs/[id]' });
    expect(lines[0]).toEqual({
      ts: '2026-10-16T09:12:03.120Z',
      level: 'info',
      event: 'command.completed',
      service: 'web',
      env: 'production',
      release: '3f2c1ab',
      correlation_id: C,
      command: 'pay.ApprovePayRun',
      outcome: 'ok',
      duration_ms: 42,
      actor_id: formatTypedId('usr', C),
      route: '/pay/runs/[id]',
    });
  });

  test('free text, emails, raw URLs and unknown keys never reach a line (DV8)', () => {
    const { lines, sink } = capture();
    const log = createLogger({ service: 'web', environment: 'production', release: '3f2c1ab', sink });
    log.warn('auth.denied', { actor_id: 'jane@example.com', route: '/auth/confirm?token=abc', reason: 'Jane forgot', ...({ message: 'free text' } as object) });
    expect(JSON.stringify(lines[0])).not.toMatch(/jane|token=abc|free text/i);
    expect(lines[0]?.['rejected_fields']).toEqual(['actor_id', 'message', 'reason', 'route']);
  });

  test('property: no arbitrary string survives sanitising except values matching a field rule', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }).filter((s) => /[\s@?]/.test(s)), (text) => {
        const { clean } = sanitiseFields({ actor_id: text, route: text, reason: text, command: text, ref_code: text });
        expect(Object.values(clean)).not.toContain(text);
      }),
    );
  });

  test('debug is off unless enabled; unknown events throw; info head sampling honours 0 bps', () => {
    const { lines, sink } = capture();
    const quiet = createLogger({ service: 'jobs', environment: 'production', release: 'local', sink, infoSampleBps: 0 });
    quiet.debug('query.slow', {});
    quiet.info('job.run.started', {});
    quiet.warn('event.deferred', {});
    expect(lines.map((l) => l.event)).toEqual(['event.deferred']);
    expect(() => quiet.warn('user.did_something' as never, {})).toThrow();
  });
});

describe('correlation (33 §8.3)', () => {
  test('inbound IDs are honoured only on trusted job calls', () => {
    expect(resolveCorrelationId(C, true, 1_760_000_000_000)).toBe(C);
    expect(resolveCorrelationId(C, false, 1_760_000_000_000)).not.toBe(C);
    expect(resolveCorrelationId('not-a-uuid', true, 1_760_000_000_000)).not.toBe('not-a-uuid');
  });

  test('trace ID is the correlation UUID without dashes', () => {
    expect(traceIdFor(C)).toBe('0192f1c47a3e7c219b8e2f6d0c1a9e55');
    expect(sentryTraceHeader(C, '0123456789abcdef', true)).toBe('0192f1c47a3e7c219b8e2f6d0c1a9e55-0123456789abcdef-1');
  });
});

describe('error reporting (33 §8.4)', () => {
  test('only internal and dependency errors are sent, fingerprinted by code and route', async () => {
    const sent: ErrorReport[] = [];
    const reporter = createErrorReporter({ sink: { send: async (r) => void sent.push(r) }, environment: 'production', release: '3f2c1ab' });
    const ctx = { correlationId: C, route: '/pay/runs/[id]', userId: formatTypedId('usr', C) };
    expect(await reporter.reportAppError(kernelError('pay', 'conflict'), ctx)).toBe(false);
    expect(await reporter.reportAppError(kernelError('pay', 'internal'), ctx)).toBe(true);
    expect(sent[0]?.fingerprint).toEqual(['PAY.INTERNAL', '/pay/runs/[id]']);
    expect(sent[0]?.traceId).toBe(traceIdFor(C));
    expect(sent[0]?.user).toEqual({ id: formatTypedId('usr', C) });
  });

  test('without a DSN the reporter is disabled and silent', async () => {
    const reporter = createErrorReporter({ sink: null, environment: 'production', release: 'x' });
    expect(reporter.enabled).toBe(false);
    expect(await reporter.reportAppError(kernelError('pay', 'internal'), { correlationId: C, route: '/' })).toBe(false);
  });

  test('exception messages are never sent; scrubbing drops bodies, cookies, query strings and headers', async () => {
    const sent: ErrorReport[] = [];
    const reporter = createErrorReporter({ sink: { send: async (r) => void sent.push(r) }, environment: 'production', release: 'x' });
    await reporter.reportException(new Error('payment for jane@example.com failed'), { correlationId: C, route: '/' });
    expect(JSON.stringify(sent[0])).not.toContain('jane');
    const scrubbed = scrubSentryEvent({ request: { data: { a: 1 }, cookies: 'c', query_string: 'q', url: 'https://app/x?t=1', headers: { cookie: 'c', 'user-agent': 'ua' } }, user: { id: 'usr_x', email: 'e' } });
    expect(scrubbed).toEqual({ request: { headers: { 'user-agent': 'ua' }, url: 'https://app/x' }, user: { id: 'usr_x' } });
  });
});
