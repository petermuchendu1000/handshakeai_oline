import { describe, expect, it } from 'vitest';
import {
  audienceOfPath,
  audienceOfQuery,
  isPassThroughPath,
  namesInternalShell,
  normaliseHost,
  resolveHost,
  shellPath,
} from '@/server/surface';

describe('host → surface routing (01 §1.2, 33 §3.4, §4.2)', () => {
  it.each([
    ['pantheonsai.com', 'marketing'],
    ['app.pantheonsai.com', 'app'],
    ['labs.pantheonsai.com', 'labs'],
    ['ops.pantheonsai.com', 'ops'],
    ['staging.pantheonsai.com', 'marketing'],
    ['staging-app.pantheonsai.com', 'app'],
    ['staging-labs.pantheonsai.com', 'labs'],
    ['staging-ops.pantheonsai.com', 'ops'],
    ['localhost:3000', 'marketing'],
    ['app.localhost:3000', 'app'],
    ['labs.localhost:8787', 'labs'],
    ['OPS.LOCALHOST:3000', 'ops'],
  ])('%s → %s', (host, surface) => {
    expect(resolveHost(host, 'production', null)).toEqual({ kind: 'surface', surface, via: 'host' });
  });

  it('redirects www to the apex', () => {
    expect(resolveHost('www.pantheonsai.com', 'production', null)).toEqual({ kind: 'redirect-apex' });
  });

  it('refuses unknown hosts in production, even with a surface cookie', () => {
    expect(resolveHost('pantheons-web.example.workers.dev', 'production', 'ops')).toEqual({
      kind: 'unknown-host',
    });
  });

  it('uses the pa_surface cookie on unknown hosts outside production', () => {
    expect(resolveHost('pantheons-web-staging.x.workers.dev', 'staging', 'labs')).toEqual({
      kind: 'surface',
      surface: 'labs',
      via: 'cookie',
    });
    expect(resolveHost('127.0.0.1:8787', 'local', 'nonsense')).toEqual({
      kind: 'surface',
      surface: 'marketing',
      via: 'default',
    });
  });

  it('a known host ignores the cookie', () => {
    expect(resolveHost('staging.pantheonsai.com', 'staging', 'ops')).toMatchObject({
      surface: 'marketing',
      via: 'host',
    });
  });

  it('normalises hosts', () => {
    expect(normaliseHost(' App.PantheonsAI.com.:443 ')).toBe('app.pantheonsai.com');
    expect(normaliseHost('[::1]:8787')).toBe('[::1]');
    expect(normaliseHost(null)).toBe('');
  });
});

describe('shell paths', () => {
  it('maps public paths to internal shell paths', () => {
    expect(shellPath('marketing', '/labs/scope')).toBe('/labs/scope');
    expect(shellPath('app', '/')).toBe('/app-shell');
    expect(shellPath('app', '/home')).toBe('/app-shell/home');
    expect(shellPath('app', '/w/brf_1')).toBe('/app-shell/w/brf_1');
    expect(shellPath('labs', '/')).toBe('/labs-shell');
    expect(shellPath('ops', '/pay/runs')).toBe('/ops-shell/pay/runs');
  });

  it('detects direct requests for internal shell segments', () => {
    expect(namesInternalShell('/app-shell/home')).toBe(true);
    expect(namesInternalShell('/OPS-SHELL')).toBe(true);
    expect(namesInternalShell('/labs')).toBe(false);
    expect(namesInternalShell('/')).toBe(false);
  });

  it('never rewrites API, Next internals, robots or the chooser', () => {
    for (const p of ['/api/health', '/api', '/_next/data/x', '/robots.txt', '/__surface', '/favicon.svg', '/favicon.ico', '/apple-touch-icon.png']) {
      expect(isPassThroughPath(p)).toBe(true);
    }
    for (const p of ['/', '/home', '/apis', '/w/1']) expect(isPassThroughPath(p)).toBe(false);
  });
});

/**
 * The audience a request declares (ADR-0045). The middleware records it so the apex can send a returning
 * visitor back to the front door they chose, and so a page that belongs to neither side can follow them.
 */
describe('audience front doors', () => {
  it('reads the audience a front door declares', () => {
    expect(audienceOfPath('/labs')).toBe('labs');
    expect(audienceOfPath('/labs/quality')).toBe('labs');
    expect(audienceOfPath('/practitioners')).toBe('practitioners');
    expect(audienceOfPath('/practitioners/fields/medicine')).toBe('practitioners');
  });

  it('declares nothing on a page that belongs to neither side', () => {
    for (const path of ['/', '/ledger', '/legal/terms', '/about', '/status', '/credits']) {
      expect(audienceOfPath(path)).toBeNull();
    }
  });

  // `/labsomething` is not the lab side, and this is the check that keeps a future route from becoming it.
  it('matches a front door, never a path that merely starts with its letters', () => {
    expect(audienceOfPath('/labsomething')).toBeNull();
    expect(audienceOfPath('/practitioners-guide')).toBeNull();
  });

  it('takes an explicit ?for= over anything else, and ignores a value it does not know', () => {
    expect(audienceOfQuery(new URLSearchParams('for=labs'))).toBe('labs');
    expect(audienceOfQuery(new URLSearchParams('for=practitioners'))).toBe('practitioners');
    expect(audienceOfQuery(new URLSearchParams('for=everyone'))).toBeNull();
    expect(audienceOfQuery(new URLSearchParams(''))).toBeNull();
  });
});
