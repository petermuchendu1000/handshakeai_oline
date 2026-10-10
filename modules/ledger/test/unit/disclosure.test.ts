/**
 * Disclosure control (20 §4.3, C15/C20, LED-6/LED-7): k-thresholds by audience and privacy unit, dominance on money
 * sums, complementary suppression in breakdowns, and cross-audience differencing. Pure functions, no DB.
 */
import { describe, expect, test } from 'vitest';
import { baseVerdict, complementaryBreakdownPass, crossAudiencePass, discloseCells, kFor, type Cell, type Thresholds, type VersionPolicy } from '../../src/domain/disclosure';

const T: Thresholds = { publicMinN: 30, publicMinProjects: 3, nonpersonMinN: 1, projectMinN: 5, dominanceMaxShareBps: 5000 };

const practitionerPolicy: VersionPolicy = { privacyUnit: 'practitioner', audiences: ['public_quarterly', 'lab_project'], minNPublic: null, minNLab: null, dominanceApplies: false, componentKinds: { value: 'count' } };
const moneyPolicy: VersionPolicy = { privacyUnit: 'practitioner', audiences: ['public_quarterly'], minNPublic: null, minNLab: null, dominanceApplies: true, componentKinds: { amount: 'money_minor' } };

function cell(over: Partial<Cell>): Cell {
  return { scopeType: 'network', scopeKey: 'all', component: 'value', labOrgId: null, valueInt: 100n, valueDec: null, n: 100, distinctContributors: 100, maxContributorShareBps: null, maxSingleTenantN: null, ...over };
}

describe('kFor', () => {
  test('public person unit uses C6.public_min_n', () => expect(kFor('public', practitionerPolicy, T)).toBe(30));
  test('lab person unit uses ledger.project_min_n', () => expect(kFor('lab', practitionerPolicy, T)).toBe(5));
  test('a version override wins over the parameter', () => expect(kFor('public', { ...practitionerPolicy, minNPublic: 50 }, T)).toBe(50));
  test('a missing parameter is null (fail closed)', () => expect(kFor('public', practitionerPolicy, { ...T, publicMinN: null })).toBeNull());
});

describe('baseVerdict', () => {
  test('n at or above k is ok', () => expect(baseVerdict(cell({ n: 30, distinctContributors: 30 }), 'public', practitionerPolicy, T)).toBe('ok'));
  test('n below k is below_min_n', () => expect(baseVerdict(cell({ n: 29, distinctContributors: 29 }), 'public', practitionerPolicy, T)).toBe('below_min_n'));
  test('too few distinct contributors is below_min_n even when n is high', () =>
    expect(baseVerdict(cell({ n: 40, distinctContributors: 12 }), 'public', practitionerPolicy, T)).toBe('below_min_n'));
  test('a missing k suppresses (fail closed)', () => expect(baseVerdict(cell({ n: 100 }), 'public', practitionerPolicy, { ...T, publicMinN: null })).toBe('below_min_n'));
  test('a dominant contributor on a money sum is dominance', () =>
    expect(baseVerdict(cell({ component: 'amount', n: 40, distinctContributors: 40, maxContributorShareBps: 6000 }), 'public', moneyPolicy, T)).toBe('dominance'));
  test('a money sum under the share limit is ok', () =>
    expect(baseVerdict(cell({ component: 'amount', n: 40, distinctContributors: 40, maxContributorShareBps: 4000 }), 'public', moneyPolicy, T)).toBe('ok'));
  test('a tenant-scoped cell is not_applicable to the public audience', () =>
    expect(baseVerdict(cell({ scopeType: 'project', labOrgId: 'l' }), 'public', practitionerPolicy, T)).toBe('not_applicable'));
});

describe('complementary breakdown suppression (LED-7)', () => {
  test('one suppressed cell with a published total suppresses the next-smallest cell', () => {
    const cells = [
      cell({ scopeType: 'network', n: 100 }),
      cell({ scopeType: 'field', scopeKey: 'a', n: 60 }),
      cell({ scopeType: 'field', scopeKey: 'b', n: 29 }),
      cell({ scopeType: 'field', scopeKey: 'c', n: 40 }),
    ];
    const base = cells.map((c) => baseVerdict(c, 'public', practitionerPolicy, T));
    const out = complementaryBreakdownPass(cells, base, practitionerPolicy);
    expect(out[2]).toBe('below_min_n');
    expect(out[3]).toBe('complementary');
    expect(out[1]).toBe('ok');
  });
});

describe('cross-audience differencing (rule 7)', () => {
  test('a public cell whose non-tenant remainder is 1..k-1 is suppressed', () => {
    const cells = [cell({ scopeType: 'network', n: 35, distinctContributors: 35, maxSingleTenantN: 20 })];
    const base = cells.map((c) => baseVerdict(c, 'public', practitionerPolicy, T));
    expect(crossAudiencePass(cells, base, practitionerPolicy, T)[0]).toBe('complementary');
  });
  test('a remainder of zero (one tenant only) is allowed', () => {
    const cells = [cell({ scopeType: 'network', n: 35, distinctContributors: 35, maxSingleTenantN: 35 })];
    const base = cells.map((c) => baseVerdict(c, 'public', practitionerPolicy, T));
    expect(crossAudiencePass(cells, base, practitionerPolicy, T)[0]).toBe('ok');
  });
});

describe('discloseCells', () => {
  test('returns a public and lab verdict per cell', () => {
    const v = discloseCells([cell({ n: 40, distinctContributors: 40 })], practitionerPolicy, T);
    expect(v[0]).toEqual({ publicDisclosure: 'ok', labDisclosure: 'not_applicable' });
  });
});
