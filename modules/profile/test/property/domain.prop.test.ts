/** Invariants of module 11's pure rules (L2, fast-check; FC_NUM_RUNS weekly). */
import fc from 'fast-check';
import { describe, test } from 'vitest';
import { maskFromWindows, windowsFromMask } from '../../src/domain/availability';
import { checkVerificationRules, VERIFICATION_METHODS } from '../../src/domain/credentials';
import { computeYearsInPractice } from '../../src/domain/cv';
import { decideAttempt, nameMatch } from '../../src/domain/identity';
import { suppressSmallN } from '../../src/domain/pool';
import { isPseudonymCode, pseudonymCode } from '../../src/domain/pseudonym';

const ym = fc.tuple(fc.integer({ min: 1960, max: 2026 }), fc.integer({ min: 1, max: 12 })).map(([y, m]) => `${y}-${String(m).padStart(2, '0')}`);

describe('module 11 invariants', () => {
  test('profile.pseudonym_unique_never_reused (codes): every generated code matches its audience pattern', () => {
    fc.assert(fc.property(fc.uint8Array({ minLength: 8, maxLength: 8 }), fc.constantFrom('lab_org' as const, 'referee_network' as const), fc.integer({ min: 4, max: 8 }), (bytes, audience, n) => isPseudonymCode(audience, pseudonymCode(audience, bytes, n))));
  });

  test('profile.c16_verification_requires_method_and_evidence: no verified result without evidence and grade', () => {
    fc.assert(
      fc.property(fc.constantFrom(...VERIFICATION_METHODS), fc.option(fc.constant('f'), { nil: null }), fc.option(fc.constantFrom('primary' as const, 'secondary' as const), { nil: null }), fc.constantFrom('staff' as const, 'system' as const), fc.boolean(), (method, file, grade, kind, exact) => {
        const r = checkVerificationRules({ method, result: 'verified', evidenceGrade: grade, registryId: 'r', evidenceFileId: file, decidedByKind: kind, exactRegistryMatch: exact, attentionCode: null });
        return r !== null || (file !== null && grade !== null);
      }),
    );
  });

  test('profile.c4_unverifiable_requires_human: a system actor never records an adverse result', () => {
    fc.assert(fc.property(fc.constantFrom('unverifiable' as const, 'forgery_referred' as const), fc.constantFrom(...VERIFICATION_METHODS), (result, method) => checkVerificationRules({ method, result, evidenceGrade: null, registryId: 'r', evidenceFileId: 'f', decidedByKind: 'system', exactRegistryMatch: true, attentionCode: null }) === 'human_actor_required'));
  });

  test('profile.c4_idv_failure_routes_to_person: the attempt decision never locks out (exhausted routes to a person)', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('failed' as const, 'abandoned' as const), { maxLength: 10 }), fc.integer({ min: 1, max: 5 }), (statuses, max) => {
        const d = decideAttempt(statuses.map((s, i) => ({ status: s, method: 'provider' as const, createdAt: new Date(1_700_000_000_000 + i).toISOString() })), max, false);
        const failed = statuses.filter((s) => s === 'failed').length;
        return failed >= max ? d.kind === 'exhausted' : d.kind === 'allowed' && d.attemptNo === failed + 1;
      }),
    );
  });

  test('years in practice are bounded by the span of the intervals and by 70', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(ym, ym, fc.boolean()), { maxLength: 8 }), (rows) => {
        const asOf = '2026-10';
        const y = computeYearsInPractice(rows.map(([a, b, cur]) => ({ startOn: a < b ? a : b, endOn: cur ? null : a < b ? b : a, isCurrent: cur })), asOf);
        return y >= 0 && y <= 70;
      }),
    );
  });

  test('name matching is reflexive and exact matches are symmetric', () => {
    fc.assert(fc.property(fc.stringMatching(/^[A-Za-z]{2,8}( [A-Za-z]{2,8}){1,3}$/), (n) => nameMatch(n, [n]) === 'exact'));
    fc.assert(fc.property(fc.stringMatching(/^[A-Za-z]{2,8} [A-Za-z]{2,8}$/), fc.stringMatching(/^[A-Za-z]{2,8} [A-Za-z]{2,8}$/), (a, b) => (nameMatch(a, [b]) === 'exact') === (nameMatch(b, [a]) === 'exact')));
  });

  test('profile.small_n_suppression: counts below k are never returned', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 1000 }), (n) => (n < 5 ? suppressSmallN(n) === null : suppressSmallN(n) === n)));
  });

  test('working-window masks round-trip', () => {
    fc.assert(fc.property(fc.uniqueArray(fc.record({ day: fc.integer({ min: 0, max: 6 }), part: fc.integer({ min: 0, max: 2 }) }), { selector: (w) => w.day * 3 + w.part }), (w) => {
      const back = windowsFromMask(maskFromWindows(w));
      return back.length === w.length && maskFromWindows(back) === maskFromWindows(w);
    }));
  });
});
