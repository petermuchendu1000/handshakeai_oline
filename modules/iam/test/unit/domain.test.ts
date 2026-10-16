/** IAM domain rules (L1): pure functions only, clock and randomness injected (33 §7.3). */
import { instant } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { deviceLabel } from '../../src/domain/device';
import { maskEmail, normaliseEmail, emailInputSchema } from '../../src/domain/email';
import { contextKeyFor, GENERIC_CONTEXT_KEY } from '../../src/domain/gated-routes';
import { ACTOR_KIND_FOR_HOST, LANDING_PATH } from '../../src/domain/hosts';
import { isReachableWhenLimited, LIMITED_SHELL_ALLOWLIST } from '../../src/domain/limited-shell';
import { mfaRequirement } from '../../src/domain/mfa-policy';
import { safeNextPath } from '../../src/domain/next-path';
import { canonicalRecoveryCode, generateRecoveryCodes, RECOVERY_CODES_PER_BATCH } from '../../src/domain/recovery-codes';
import { sessionExpiryAtStart, shouldTouch, slideIdleExpiry } from '../../src/domain/session-policy';
import { isStepUpRecent, stepUpWindowSeconds } from '../../src/domain/step-up';
import { signStandardWebhook, verifyStandardWebhook } from '../../src/domain/standard-webhooks';
import { registerAttempt, throttleKey } from '../../src/domain/throttle';

const T0 = instant('2026-10-16T09:00:00.000Z');
const policy = { practitionerIdleHours: 12, practitionerMaxDays: 30, opsMaxHours: 8, labMaxHours: 12 };

describe('email', () => {
  test('normalises and masks without revealing length', () => {
    expect(normaliseEmail('  Ada.Lovelace@Example.ORG ')).toBe('ada.lovelace@example.org');
    expect(maskEmail('ada.lovelace@example.org')).toBe('a••••@example.org');
    expect(maskEmail('a@example.org')).toBe('a••••@example.org');
    expect(emailInputSchema.safeParse('not-an-email').success).toBe(false);
  });
});

// 33 §7.2 "Carrying the ID": the `describe` title STARTS with the ID, so every case below carries it
// ("several cases may share one ID"). With the ID mid-sentence no case carried it and A-27 recorded it as
// never run.
describe('iam.reauth_preserves_next: next path (open-redirect guard)', () => {
  test.each([
    ['/settings/security', '/settings/security'],
    ['/pay/statements/1?x=1', '/pay/statements/1?x=1'],
    ['//evil.example', null],
    ['https://evil.example', null],
    ['/\\evil.example', null],
    ['/auth/check-email', null],
    ['/api/jobs/x', null],
    ['', null],
  ])('%s → %s', (raw, expected) => expect(safeNextPath(raw)).toBe(expected));
});

describe('hosts decide the actor kind (00 §5.1)', () => {
  test('app → practitioner, labs → lab member, ops → staff; landing pages', () => {
    expect(ACTOR_KIND_FOR_HOST).toEqual({ app: 'practitioner', labs: 'lab_member', ops: 'staff' });
    expect(LANDING_PATH.app).toBe('/home');
  });
});

describe('auth throttles', () => {
  const p = { limit: 3, windowSeconds: 600 };
  test('allows up to the limit, then locks until the window ends', () => {
    let state = null;
    for (let i = 0; i < 3; i += 1) {
      const d = registerAttempt(state, p, T0);
      expect(d.allowed).toBe(true);
      state = d.next;
    }
    const blocked = registerAttempt(state, p, T0);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAt).toBe('2026-10-16T09:10:00.000Z');
    expect(registerAttempt(blocked.next, p, instant('2026-10-16T09:05:00.000Z')).allowed).toBe(false);
    expect(registerAttempt(blocked.next, p, instant('2026-10-16T09:10:00.000Z')).allowed).toBe(true);
  });
  test('keys follow the table check', () => expect(throttleKey('otp_request', 'email', 'ab12')).toBe('otp_request:email:ab12'));
});

describe('session policy (35 R-084 defaults read as parameters)', () => {
  test('practitioner: 12 h idle sliding inside 30 days; ops: 8 h absolute', () => {
    const app = sessionExpiryAtStart('app', T0, policy);
    expect(app).toEqual({ idleExpiresAt: '2026-10-16T21:00:00.000Z', absoluteExpiresAt: '2026-11-15T09:00:00.000Z', sliding: true });
    const ops = sessionExpiryAtStart('ops', T0, policy);
    expect(ops.absoluteExpiresAt).toBe('2026-10-16T17:00:00.000Z');
    expect(ops.sliding).toBe(false);
    expect(slideIdleExpiry(instant('2026-11-15T08:00:00.000Z'), app.absoluteExpiresAt, 12)).toBe(app.absoluteExpiresAt);
    expect(shouldTouch(T0, instant('2026-10-16T09:04:59.000Z'), 300)).toBe(false);
    expect(shouldTouch(T0, instant('2026-10-16T09:05:00.000Z'), 300)).toBe(true);
  });
});

describe('MFA requirement (35 R-080)', () => {
  test('staff always required; practitioners nudged unless restricted tier or Referee', () => {
    expect(mfaRequirement({ actorKind: 'staff' })).toEqual({ requirement: 'required', reason: 'staff' });
    expect(mfaRequirement({ actorKind: 'practitioner' }).requirement).toBe('nudged');
    expect(mfaRequirement({ actorKind: 'practitioner', isReferee: true }).reason).toBe('referee');
    expect(mfaRequirement({ actorKind: 'lab_member', labRoleRequiresMfa: true }).reason).toBe('lab_role');
  });
});

describe('recovery codes', () => {
  test('ten distinct codes, canonical form case- and separator-insensitive', () => {
    let n = 0;
    const random = { bytes: (len: number) => Uint8Array.from({ length: len }, () => (n++ * 37) & 0xff) };
    const codes = generateRecoveryCodes(random);
    expect(codes).toHaveLength(RECOVERY_CODES_PER_BATCH);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    const first = codes[0] as string;
    expect(canonicalRecoveryCode(first.toLowerCase())).toBe(first.replace('-', ''));
    expect(canonicalRecoveryCode('short')).toBeNull();
  });
});

describe('iam.limited_shell_keeps_pay_and_standing', () => {
  test('Pay, Standing, Help, Data and Delete stay reachable; other routes do not', () => {
    for (const path of ['/pay', '/pay/statements/1', '/standing/notices/2', '/help', '/settings/privacy', '/settings/security', '/settings/delete', '/notifications']) {
      expect(isReachableWhenLimited(path)).toBe(true);
    }
    for (const path of ['/briefs', '/home', '/payx', '/settings/profile']) expect(isReachableWhenLimited(path)).toBe(false);
    expect(Object.isFrozen(LIMITED_SHELL_ALLOWLIST)).toBe(true);
  });
});

describe('S-05 context registry and device labels', () => {
  test('known routes get a specific key, unknown a generic one, none without next', () => {
    expect(contextKeyFor('/pay/statements/abc')).toBe('S-05.context.payStatement');
    expect(contextKeyFor('/unknown')).toBe(GENERIC_CONTEXT_KEY);
    expect(contextKeyFor(null)).toBeNull();
  });
  test('browser and OS family only, never the raw user agent', () => {
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7; rv:131.0) Gecko/20100101 Firefox/131.0')).toBe('Firefox on macOS');
    expect(deviceLabel(null)).toBeNull();
  });
});

describe('Standard Webhooks (Send Email Hook)', () => {
  const secret = `v1,whsec_${Buffer.from('a'.repeat(32)).toString('base64')}`;
  test('valid, tampered, stale and missing', async () => {
    const now = 1_800_000_000;
    const sig = await signStandardWebhook(secret, 'msg_1', now, '{"a":1}');
    const base = { secret, id: 'msg_1', timestamp: String(now), signatureHeader: sig, body: '{"a":1}', nowSeconds: now };
    expect(await verifyStandardWebhook(base)).toBe('valid');
    expect(await verifyStandardWebhook({ ...base, signatureHeader: `v1,other ${sig}` })).toBe('valid');
    expect(await verifyStandardWebhook({ ...base, body: '{"a":2}' })).toBe('bad_signature');
    expect(await verifyStandardWebhook({ ...base, nowSeconds: now + 301 })).toBe('stale');
    expect(await verifyStandardWebhook({ ...base, id: null })).toBe('missing_headers');
  });
});

describe('step-up window (10 §5.2 RequireRecentMfa, 35 R-081)', () => {
  test('iam.step_up_window_never_longer_than_the_parameter: a longer request is clamped', () => {
    expect(stepUpWindowSeconds(600, 3600)).toBe(600);
    expect(stepUpWindowSeconds(600, 120)).toBe(120);
    expect(stepUpWindowSeconds(600, null)).toBe(600);
    expect(stepUpWindowSeconds(600, 0)).toBe(600);
  });

  test('iam.step_up_fails_closed: an unknown or future step-up is never recent', () => {
    const now = '2026-10-10T12:00:00.000Z';
    expect(isStepUpRecent(null, now, 600)).toBe(false);
    expect(isStepUpRecent('2026-10-10T12:00:01.000Z', now, 600)).toBe(false);
    expect(isStepUpRecent('not-a-time', now, 600)).toBe(false);
    expect(isStepUpRecent('2026-10-10T11:50:00.000Z', now, 600)).toBe(true);
    expect(isStepUpRecent('2026-10-10T11:49:59.000Z', now, 600)).toBe(false);
  });
});
