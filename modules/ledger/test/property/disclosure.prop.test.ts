/**
 * Property: for any set of practitioner-count cells, after disclosure control no public cell marked `ok` has fewer
 * than k distinct contributors, and no additive breakdown leaves exactly one suppressed cell beside a published
 * total (LED-6, LED-7). Test IDs: ledger.public_figures_never_below_min_n, ledger.complementary_suppression_blocks_differencing.
 */
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { discloseCells, type Cell, type Thresholds, type VersionPolicy } from '../../src/domain/disclosure';

const T: Thresholds = { publicMinN: 30, publicMinProjects: 3, nonpersonMinN: 1, projectMinN: 5, dominanceMaxShareBps: 5000 };
const policy: VersionPolicy = { privacyUnit: 'practitioner', audiences: ['public_quarterly'], minNPublic: null, minNLab: null, dominanceApplies: false, componentKinds: { value: 'count' } };

const fieldCell = fc.record({ n: fc.integer({ min: 0, max: 500 }) }).map(({ n }, i = 0): Cell => ({ scopeType: 'field', scopeKey: `f${i}`, component: 'value', labOrgId: null, valueInt: BigInt(n), valueDec: null, n, distinctContributors: n, maxContributorShareBps: null, maxSingleTenantN: null }));

describe('disclosure properties', () => {
  test('ledger.public_figures_never_below_min_n: no ok public cell has n < k', () => {
    fc.assert(
      fc.property(fc.array(fieldCell, { maxLength: 8 }), (cells) => {
        const keyed = cells.map((c, i) => ({ ...c, scopeKey: `f${i}` }));
        const verdicts = discloseCells(keyed, policy, T);
        keyed.forEach((c, i) => {
          if (verdicts[i]!.publicDisclosure === 'ok') expect(c.n).toBeGreaterThanOrEqual(30);
        });
      }),
    );
  });

  test('ledger.complementary_suppression_blocks_differencing: a published additive breakdown never has exactly one suppressed cell', () => {
    fc.assert(
      fc.property(fc.integer({ min: 30, max: 500 }), fc.array(fieldCell, { minLength: 2, maxLength: 6 }), (total, cells) => {
        const network: Cell = { scopeType: 'network', scopeKey: 'all', component: 'value', labOrgId: null, valueInt: BigInt(total), valueDec: null, n: total, distinctContributors: total, maxContributorShareBps: null, maxSingleTenantN: null };
        const keyed = cells.map((c, i) => ({ ...c, scopeKey: `f${i}` }));
        const all = [network, ...keyed];
        const verdicts = discloseCells(all, policy, T);
        const fieldVerdicts = verdicts.slice(1);
        const networkPublished = verdicts[0]!.publicDisclosure === 'ok';
        const suppressed = fieldVerdicts.filter((v) => v.publicDisclosure !== 'ok' && v.publicDisclosure !== 'not_applicable').length;
        if (networkPublished && keyed.length >= 2) expect(suppressed === 1).toBe(false);
      }),
    );
  });
});
