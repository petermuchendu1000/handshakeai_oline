import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseJobsVars, ConfigInvalidError } from '../src/env';
import { HEARTBEAT_JOB, runHeartbeat } from '../src/heartbeat';

const vars = parseJobsVars({
  ENVIRONMENT: 'staging',
  RELEASE_SHA: 'abc1234',
  WEB_ORIGIN: 'https://staging.pantheonsai.com',
});

afterEach(() => vi.restoreAllMocks());

function captureLogs() {
  const lines: Record<string, unknown>[] = [];
  const push = (line: unknown) => lines.push(JSON.parse(String(line)) as Record<string, unknown>);
  vi.spyOn(console, 'log').mockImplementation(push);
  vi.spyOn(console, 'error').mockImplementation(push);
  return lines;
}

describe('jobs heartbeat tick (ADR-0020 §4, 33 §8.6)', () => {
  it('calls /api/health on the web origin and logs started + finished as JSON', async () => {
    const lines = captureLogs();
    const seen: Request[] = [];
    const result = await runHeartbeat(
      vars,
      async (request) => {
        seen.push(request);
        return Response.json({ ok: true, release: 'def5678', environment: 'staging' });
      },
      new Date('2026-10-08T12:00:00Z'),
    );
    expect(seen[0]?.url).toBe('https://staging.pantheonsai.com/api/health');
    expect(seen[0]?.headers.get('x-correlation-id')).toBe(result.correlationId);
    expect(result).toMatchObject({ outcome: 'ok', status: 200, webRelease: 'def5678' });
    expect(lines.map((l) => l.event)).toEqual(['job.run.started', 'job.run.finished']);
    expect(lines[1]).toMatchObject({ level: 'info', service: 'jobs', job: HEARTBEAT_JOB, outcome: 'ok' });
    expect(lines.every((l) => !('message' in l))).toBe(true);
  });

  it('reports a failed tick when the web health is not ok', async () => {
    const lines = captureLogs();
    const result = await runHeartbeat(
      vars,
      async () => Response.json({ ok: false, code: 'CONFIG_INVALID' }, { status: 500 }),
      new Date(),
    );
    expect(result).toMatchObject({ outcome: 'failed', status: 500 });
    expect(lines[1]).toMatchObject({ level: 'error', error_code: 'WEB_HEALTH_NOT_OK' });
  });

  it('reports an unreachable web Worker', async () => {
    const lines = captureLogs();
    const result = await runHeartbeat(vars, async () => Promise.reject(new TypeError('network')), new Date());
    expect(result).toMatchObject({ outcome: 'failed', status: null });
    expect(lines[1]).toMatchObject({ error_code: 'WEB_HEALTH_UNREACHABLE' });
  });

  it('rejects invalid configuration', () => {
    expect(() => parseJobsVars({ ENVIRONMENT: 'staging', RELEASE_SHA: 'dev' })).toThrow(ConfigInvalidError);
  });
});
