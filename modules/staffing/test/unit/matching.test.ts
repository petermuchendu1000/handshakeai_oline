import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { canonicalJson, canonicalSha256, sha256Hex } from '../../src/domain/hash';
import {
  ALLOWED_FEATURE_COLUMNS,
  belowPrivateMinimum,
  boardClass,
  compareTiers,
  evaluateGates,
  FORBIDDEN_FACTORS,
  freeSeconds,
  mustRowsNotOnListing,
  preferredBand,
  runMatching,
  validatePolicyShape,
  type GateResult,
} from '../../src/domain/matching';
import { matchInput, type FeatureFacts } from '../../src/domain/snapshots';
import { candidate, context, engagement, LAB, OTHER_LAB, PANEL, pid, policy, spec, SUB_FIELD, FIELD } from '../fixtures/domain';

const gate = (results: GateResult[], code: string) => results.find((g) => g.gate === code);

describe('hash', () => {
  test('sha256Hex equals node:crypto for ASCII and UTF-8 input', () => {
    for (const text of ['', 'abc', 'é ü — 漢字', 'x'.repeat(1000)]) {
      expect(sha256Hex(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
    }
  });
  test('canonical JSON sorts keys and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [2, 'x'] } })).toBe('{"a":{"c":[2,"x"]},"b":1}');
    expect(canonicalSha256({ a: 1, b: 2 })).toBe(canonicalSha256({ b: 2, a: 1 }));
  });
});

describe('gates (14 §4.5.3)', () => {
  test('an admitted, qualified candidate passes every gate', () => {
    const results = evaluateGates(engagement(), spec(), candidate(1), policy(), context());
    expect(results.every((g) => g.passed)).toBe(true);
    expect(results.map((g) => g.gate)).toHaveLength(13);
  });

  test('G1 needs admission to one of the engagement panels', () => {
    expect(gate(evaluateGates(engagement(), spec(), candidate(1, { admittedPanelIds: [] }), policy(), context()), 'G1')?.passed).toBe(false);
  });

  test('G2 checks listing musts and spec musts; sub-field and credential jurisdiction wildcards', () => {
    const e = engagement({ listingMusts: [{ kind: 'field', fieldId: FIELD, subFieldId: SUB_FIELD }, { kind: 'credential', credentialTypeId: 'lic', jurisdiction: 'US-*' }] });
    const without = gate(evaluateGates(e, spec(), candidate(1), policy(), context()), 'G2');
    expect(without?.passed).toBe(false);
    expect(without?.reasons.map((r) => r.code)).toEqual(['needs_credential']);
    const withCred = candidate(1, { verifiedCredentials: [{ credentialTypeId: 'lic', jurisdiction: 'US-NY', verifiedOn: '2026-01-01', expiresOn: null }] });
    expect(gate(evaluateGates(e, spec(), withCred, policy(), context()), 'G2')?.passed).toBe(true);
    const expiring = candidate(1, { verifiedCredentials: [{ credentialTypeId: 'lic', jurisdiction: 'US-NY', verifiedOn: '2026-01-01', expiresOn: '2026-10-31' }] });
    expect(gate(evaluateGates(e, spec(), expiring, policy(), context()), 'G2')?.passed).toBe(false);
  });

  test('G3 needs an eligible country on the listing and work authorisation', () => {
    const r1 = evaluateGates(engagement(), spec(), candidate(1, { countryCode: 'FR', workAuthorisationCountries: ['FR'] }), policy(), context());
    expect(gate(r1, 'G3')?.reasons.map((r) => r.code)).toEqual(['country_not_eligible']);
    const r2 = evaluateGates(engagement(), spec(), candidate(1, { workAuthorisationCountries: [] }), policy(), context());
    expect(gate(r2, 'G3')?.reasons.map((r) => r.code)).toEqual(['needs_work_authorisation']);
    const r3 = evaluateGates(engagement(), spec(), candidate(1), policy(), context({ countryEligible: { GB: false } }));
    expect(gate(r3, 'G3')?.passed).toBe(false);
  });

  test('G5 offer restriction names only the account review reference', () => {
    const r = gate(evaluateGates(engagement(), spec(), candidate(1, { offerRestricted: true, restrictionReviewRef: 'AR-1' }), policy(), context()), 'G5');
    expect(r?.reasons).toEqual([{ code: 'offers_paused_restriction', params: { account_review_ref: 'AR-1' }, audience: 'both' }]);
  });

  test('G7 compares free capacity with the minimum fraction of expected hours', () => {
    const busy = candidate(1, { availableWeeklySeconds: 10 * 3600, committedWeeklySeconds: 6 * 3600 });
    expect(gate(evaluateGates(engagement(), spec(), busy, policy(), context()), 'G7')?.passed).toBe(false);
    expect(freeSeconds(busy)).toBe(4 * 3600);
    expect(freeSeconds({ availableWeeklySeconds: null, committedWeeklySeconds: 0 })).toBe(0);
  });

  test('G8 private minimum: same currency, per-unit without estimate, missing FX and the tolerance margin', () => {
    const min = { amountMinor: '5000', currency: 'GBP', unit: 'hour' as const };
    expect(belowPrivateMinimum({ amountMinor: '6000', currency: 'GBP', unit: 'hour' }, null, min, 0, {})).toBe(false);
    expect(belowPrivateMinimum({ amountMinor: '4999', currency: 'GBP', unit: 'hour' }, null, min, 0, {})).toBe(true);
    expect(belowPrivateMinimum({ amountMinor: '900', currency: 'GBP', unit: 'item' }, null, min, 0, {})).toBe(true);
    expect(belowPrivateMinimum({ amountMinor: '900', currency: 'GBP', unit: 'item' }, '5100', min, 0, {})).toBe(false);
    expect(belowPrivateMinimum({ amountMinor: '7000', currency: 'USD', unit: 'hour' }, null, min, 0, {})).toBe(true);
    // 5000 GBP minor at 1.27 → 6350 USD minor; +2% tolerance → 6477.
    expect(belowPrivateMinimum({ amountMinor: '6400', currency: 'USD', unit: 'hour' }, null, min, 200, { GBP: 1_270_000 })).toBe(true);
    expect(belowPrivateMinimum({ amountMinor: '6500', currency: 'USD', unit: 'hour' }, null, min, 200, { GBP: 1_270_000 })).toBe(false);
    const r = gate(evaluateGates(engagement(), spec(), candidate(1, { privateMinimum: { amountMinor: '9000', currency: 'GBP', unit: 'hour' } }), policy(), context()), 'G8');
    expect(r?.reasons.map((x) => `${x.code}:${x.audience}`)).toEqual(['below_private_minimum:practitioner', 'below_private_minimum_flag:staff']);
  });

  test('staffing.protected_requires_opt_in: G9 needs the opt-in and no active step-away', () => {
    const e = engagement({ protectedCategory: 'sample_category' });
    expect(gate(evaluateGates(e, spec(), candidate(1), policy(), context()), 'G9')?.passed).toBe(false);
    expect(gate(evaluateGates(e, spec(), candidate(1, { protectedCategories: ['sample_category'] }), policy(), context()), 'G9')?.passed).toBe(true);
    const away = candidate(1, { protectedCategories: ['sample_category'], protectedSteppedAwayUntil: '2026-12-01T00:00:00Z' });
    expect(gate(evaluateGates(e, spec(), away, policy(), context()), 'G9')?.passed).toBe(false);
  });

  test('G10 start date slack, G11 one offer per engagement, G12 open offer limit', () => {
    expect(gate(evaluateGates(engagement(), spec(), candidate(1, { availableFromOn: '2026-11-09' }), policy(), context()), 'G10')?.passed).toBe(true);
    expect(gate(evaluateGates(engagement(), spec(), candidate(1, { availableFromOn: '2026-11-10' }), policy(), context()), 'G10')?.passed).toBe(false);
    expect(gate(evaluateGates(engagement(), spec(), candidate(1, { hasOfferOrPlacementOnEngagement: true }), policy(), context()), 'G11')?.passed).toBe(false);
    expect(gate(evaluateGates(engagement(), spec(), candidate(1, { openOfferCount: 3 }), policy(), context()), 'G12')?.passed).toBe(false);
  });

  test('G13 conflicts and the concurrent task family never name the other lab', () => {
    const e = engagement({ excludeConcurrentTaskFamily: true, taskFamily: 'rubrics' });
    const p = candidate(1, { liveTaskFamilies: [{ labOrgId: OTHER_LAB, sector: 'Sample sector', taskFamily: 'rubrics' }] });
    const r = gate(evaluateGates(e, spec(), p, policy(), context()), 'G13');
    expect(r?.reasons).toEqual([{ code: 'concurrent_task_family', params: {}, audience: 'both' }]);
    expect(JSON.stringify(r)).not.toContain(OTHER_LAB);
    const sameLab = candidate(1, { liveTaskFamilies: [{ labOrgId: LAB, sector: 'Sample sector', taskFamily: 'rubrics' }] });
    expect(gate(evaluateGates(e, spec(), sameLab, policy(), context()), 'G13')?.passed).toBe(true);
    const conflict = candidate(1, { declaredConflicts: [{ kind: 'lab_org', ref: LAB }] });
    expect(gate(evaluateGates(engagement(), spec(), conflict, policy(), context()), 'G13')?.passed).toBe(false);
  });

  test('every gate is evaluated, no short circuit', () => {
    const bad = candidate(1, { admittedPanelIds: [], offerRestricted: true, openOfferCount: 9 });
    const failed = evaluateGates(engagement(), spec(), bad, policy(), context()).filter((g) => !g.passed).map((g) => g.gate);
    expect(failed).toEqual(['G1', 'G5', 'G12']);
  });
});

describe('ranking and selection (14 §4.5.4)', () => {
  test('preferred bands', () => {
    expect(preferredBand(0, 0)).toBe(3);
    expect(preferredBand(3, 3)).toBe(3);
    expect(preferredBand(2, 3)).toBe(2);
    expect(preferredBand(1, 3)).toBe(1);
    expect(preferredBand(0, 3)).toBe(0);
  });

  test('idle candidates (T3) rank before recently offered ones in the same band', () => {
    const recent = candidate(1, { lastOfferedAt: '2026-10-08T00:00:00Z' });
    const idle = candidate(2, { lastOfferedAt: '2026-09-01T00:00:00Z' });
    const run = runMatching({ engagement: engagement(), spec: spec(), policy: policy(), context: context(), placesOpen: 1, mix: {}, candidates: [recent, idle] });
    const ranked = run.candidates.filter((c) => c.rankPosition !== null).sort((a, b) => (a.rankPosition as number) - (b.rankPosition as number));
    expect(ranked[0]?.practitionerId).toBe(pid(2));
    expect(ranked[0]?.reasons.map((r) => r.code)).toContain('idle_priority');
  });

  test('a higher preferred band beats idle time', () => {
    const s = spec({ rows: [{ strength: 'preferred', criterion: { kind: 'language', language: 'fr', proficiencies: ['native'] } }] });
    const fr = candidate(1, { languages: [{ language: 'fr', proficiency: 'native' }], lastOfferedAt: '2026-10-08T00:00:00Z' });
    const idle = candidate(2, { lastOfferedAt: '2026-08-01T00:00:00Z' });
    const run = runMatching({ engagement: engagement(), spec: s, policy: policy({ idleFloorShareBps: 0 }), context: context(), placesOpen: 2, mix: {}, candidates: [idle, fr] });
    expect(run.candidates.find((c) => c.practitionerId === pid(1))?.rankPosition).toBe(1);
  });

  test('composition targets promote within the same band only', () => {
    const s = spec({ placesNeeded: 2, compositionTargets: [{ category: 'community', targetShareBps: 5_000 }] });
    const a = candidate(1, { lastOfferedAt: '2026-10-01T00:00:00Z' });
    const b = candidate(2, { lastOfferedAt: '2026-10-05T00:00:00Z', practiceSetting: 'community', fields: [{ fieldId: FIELD, subFieldIds: [], years: 3, currentPractice: true, practiceSetting: 'community' }] });
    const run = runMatching({ engagement: engagement(), spec: s, policy: policy({ idleFloorShareBps: 0 }), context: context(), placesOpen: 1, mix: {}, candidates: [a, b] });
    const top = run.candidates.find((c) => c.rankPosition === 1);
    expect(top?.practitionerId).toBe(pid(2));
    expect(top?.promoted).toEqual({ kind: 'composition_target', category: 'community' });
  });

  test('ineligible candidates have no rank and carry their gate reasons', () => {
    const run = runMatching({ engagement: engagement(), spec: spec(), policy: policy(), context: context(), placesOpen: 1, mix: {}, candidates: [candidate(1, { admittedPanelIds: [] })] });
    expect(run.candidates[0]?.rankPosition).toBeNull();
    expect(run.candidates[0]?.reasons.map((r) => r.code)).toEqual(['needs_panel_admission']);
    expect(run.gateFailureCounts).toEqual({ G1: 1 });
    expect(run.eligibleN).toBe(0);
  });

  test('T7 closes the order so it is total', () => {
    const t = { t2Band: 3, t2Met: 0, t2Total: 0, t3Idle: false, t4StepsDone: 0, t4StepsTotal: 0, t5CapacityFit: true, t6DaysWaiting: 1 };
    expect(compareTiers({ ...t, t7Tiebreak: 'a' }, { ...t, t7Tiebreak: 'b' }, [])).toBeLessThan(0);
  });
});

describe('staffing.match_run_replay_is_identical', () => {
  test('the same snapshot gives the same result and hash, whatever the candidate order', () => {
    const inputs = { engagement: engagement(), spec: spec(), policy: policy(), context: context(), placesOpen: 2, mix: {}, candidates: [candidate(3), candidate(1), candidate(2, { lastOfferedAt: '2026-08-01T00:00:00Z' })] };
    const a = runMatching(inputs);
    const b = runMatching({ ...inputs, candidates: [...inputs.candidates].reverse() });
    expect(b).toEqual(a);
    expect(a.inputSha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('staffing.matching_uses_only_allowlisted_factors', () => {
  test('MatchInput built from features carries no forbidden factor key', () => {
    const facts: FeatureFacts & Record<string, unknown> = {
      practitionerId: pid(1), admittedPanelIds: [PANEL], fields: [], verifiedCredentials: [], languages: [], level: 'practitioner', qualificationBands: [],
      countryCode: 'GB', workAuthorisationCountries: ['GB'], availableWeeklySeconds: 3600, committedWeeklySeconds: 0, availableFromOn: null, privateMinimum: null,
      offerRestricted: false, restrictionReviewRef: null, lookingForWorkPausedUntil: null, protectedCategories: [], protectedSteppedAwayUntil: null,
      declaredConflicts: [], trainedStandardIds: [], calibratedStandardIds: [], identityVerifiedOn: null, mfaEnrolled: false, lastOfferedAt: null, firstAdmittedAt: null,
      // Extra facts a careless caller might pass: they must not cross into the evaluator.
      earnings: 1, declines: 2, review_agreement_rate: 3, name: 'Sample Name',
    };
    const input = matchInput(facts, FIELD, undefined, []) as unknown as Record<string, unknown>;
    for (const key of ['earnings', 'declines', 'review_agreement_rate', 'name', 'gender', 'age', 'nationality', 'referral_source', 'time_zone']) {
      expect(key in input).toBe(false);
    }
  });

  test('only the private minimum and the country appear in both lists, and they are gates (G8, G3), never sort keys', () => {
    const overlap = ALLOWED_FEATURE_COLUMNS.filter((c) => (FORBIDDEN_FACTORS as readonly string[]).includes(c));
    expect(overlap.sort()).toEqual(['country_code', 'private_min_rate_minor']);
    const a = candidate(1, { lastOfferedAt: '2026-09-01T00:00:00Z' });
    const b = candidate(2, { lastOfferedAt: '2026-09-01T00:00:00Z' });
    const base = runMatching({ engagement: engagement(), spec: spec(), policy: policy(), context: context(), placesOpen: 2, mix: {}, candidates: [a, b] });
    const changed = runMatching({
      engagement: engagement(), spec: spec(), policy: policy(), context: context(), placesOpen: 2, mix: {},
      candidates: [{ ...a, countryCode: 'US', workAuthorisationCountries: ['US'], privateMinimum: { amountMinor: '100', currency: 'GBP', unit: 'hour' } }, b],
    });
    expect(changed.candidates.map((c) => c.rankPosition)).toEqual(base.candidates.map((c) => c.rankPosition));
  });

  test('a policy naming a forbidden factor or an unknown gate is refused', () => {
    expect(validatePolicyShape(['G1', 'G2'], ['T2'], ['idle_priority_days'])).toBeNull();
    expect(validatePolicyShape(['G1', 'G1'], ['T2'], [])).toBe('gates');
    expect(validatePolicyShape(['G14'], [], [])).toBe('gates');
    expect(validatePolicyShape([], ['T1'], [])).toBe('tiers');
    expect(validatePolicyShape([], [], ['earnings'])).toBe('parameters');
  });
});

describe('staffing.spec_must_rows_on_listing', () => {
  test('a spec must row not published on the listing is reported; field rows are implied by the panel', () => {
    const lang = { kind: 'language' as const, language: 'fr', proficiencies: ['native'] };
    const s = spec({ rows: [{ strength: 'must', criterion: lang }, { strength: 'must', criterion: { kind: 'field', fieldId: FIELD } }, { strength: 'preferred', criterion: { kind: 'current_practice' } }] });
    expect(mustRowsNotOnListing(engagement(), s)).toEqual([lang]);
    expect(mustRowsNotOnListing(engagement({ listingMusts: [lang] }), s)).toEqual([]);
  });
});

describe('E-16 board class', () => {
  const pass = (g: string): GateResult => ({ gate: g as GateResult['gate'], passed: true, reasons: [] });
  const failG = (g: string): GateResult => ({ gate: g as GateResult['gate'], passed: false, reasons: [] });
  test('classes 0–3', () => {
    expect(boardClass([pass('G1')], { done: 2, total: 2 })).toBe(0);
    expect(boardClass([pass('G1')], { done: 1, total: 2 })).toBe(1);
    expect(boardClass([failG('G7')], { done: 0, total: 0 })).toBe(2);
    expect(boardClass([failG('G7'), failG('G3')], { done: 0, total: 0 })).toBe(3);
  });
});
