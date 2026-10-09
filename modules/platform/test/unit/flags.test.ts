/** FlagRulesV1 evaluation (26 §4.8 item 4): deterministic per subject, fail closed on malformed rules. */
import { describe, expect, test } from 'vitest';
import { evaluateFlagRules } from '../../src/domain/flags';

const subject = { environment: 'staging', actorKind: 'practitioner', userId: 'u1', labOrgId: null, bucket: 4200 };

describe('flag rules', () => {
  test('default, environment override, allow-lists and rollout', () => {
    expect(evaluateFlagRules({ default: false }, subject, false)).toBe(false);
    expect(evaluateFlagRules({ default: false, environments: { staging: true } }, subject, false)).toBe(true);
    expect(evaluateFlagRules({ default: false, user_ids: ['u1'] }, subject, false)).toBe(true);
    expect(evaluateFlagRules({ default: false, rollout_bps: 4201 }, subject, false)).toBe(true);
    expect(evaluateFlagRules({ default: false, rollout_bps: 4200 }, subject, false)).toBe(false);
    expect(evaluateFlagRules({ default: 'variant_b' }, subject, false)).toBe('variant_b');
  });
  test('malformed rules fall back to the declared default', () => {
    expect(evaluateFlagRules({ rollout_bps: 'all' }, subject, true)).toBe(true);
    expect(evaluateFlagRules(null, subject, false)).toBe(false);
  });
});
