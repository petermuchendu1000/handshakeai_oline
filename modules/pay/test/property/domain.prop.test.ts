import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { hourlyAmount } from '../../src/domain/money';
import { capSecondsFor, paidSecondsFor, priceSession, type CardTerms } from '../../src/domain/pricing';
import { nextStatus, TERMINAL_STATUSES } from '../../src/domain/line-machine';
import { LINE_STATUSES, type LineStatus } from '../../src/domain/types';
import { calculateWindDown, windDownAccrual } from '../../src/domain/wind-down';
import { lateCredit, businessDaysBetween, WEEKDAYS_ONLY, addDays } from '../../src/domain/schedule';
import { groupItems, type PayeeView } from '../../src/domain/runs';
import { statementTotals, type StatementSourceLine } from '../../src/domain/statements';
import { canonicalJson } from '../../src/domain/canonical';
import { pickRateCard, type RateCardRow } from '../../src/domain/rate-lookup';

const seconds = fc.integer({ min: 0, max: 200_000 });
const rate = fc.bigInt({ min: 1n, max: 1_000_000n });

describe('pay properties', () => {
  test('pay.c1.overrun_paid_to_cap: paid never exceeds credited or the cap, and every credited second up to the cap is paid', () => {
    fc.assert(fc.property(seconds, fc.option(seconds, { nil: null }), (credited, cap) => {
      const paid = paidSecondsFor(credited, cap);
      expect(paid).toBeLessThanOrEqual(credited);
      if (cap !== null) expect(paid).toBe(Math.min(credited, cap));
      else expect(paid).toBe(credited);
    }));
  });

  test('pay.money.hourly_is_monotone_and_within_half_a_minor_unit', () => {
    fc.assert(fc.property(rate, seconds, seconds, (r, a, b) => {
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      expect(hourlyAmount(r, lo) <= hourlyAmount(r, hi)).toBe(true);
      const exact2 = r * BigInt(hi) * 2n; // twice the exact amount × 3600
      const got = hourlyAmount(r, hi) * 7200n;
      const diff = got > exact2 ? got - exact2 : exact2 - got;
      expect(diff <= 3600n).toBe(true);
    }));
  });

  test('pay.c3.line_rate_never_below_locked_rate (property)', () => {
    fc.assert(fc.property(rate, fc.option(rate, { nil: null }), fc.integer({ min: 1, max: 20000 }), (snap, locked, credited) => {
      const card: CardTerms = { rateCardId: 'c', rateMethodVersionId: 'v', rateMinor: snap, rateUnit: 'hour', currency: 'GBP', estimateMinSeconds: null, estimateMaxSeconds: null, capSeconds: null, overrunCapKind: 'multiple_of_estimate_max', overrunCapMultipleBps: null, protectedPremiumBps: 0, unitOverrunRule: 'none' };
      const p = priceSession({ subjectType: 'brief', paySubject: 'pairwise', creditedSeconds: credited, estimateMinSeconds: null, estimateMaxSeconds: null, isProtected: false, card, snapshotRateMinor: snap, lockedRateMinor: locked, unitAmountMinor: null });
      const r0 = p.lines[0]?.rateMinor ?? 0n;
      expect(r0 >= snap).toBe(true);
      if (locked !== null) expect(r0 >= locked).toBe(true);
    }));
  });

  test('cap from the published multiple is never below the estimate maximum', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 100_000 }), fc.integer({ min: 10001, max: 50000 }), (est, bps) => {
      const cap = capSecondsFor({ overrunCapKind: 'multiple_of_estimate_max', overrunCapMultipleBps: bps, capSeconds: null }, est);
      expect(cap).not.toBeNull();
      expect(cap as number).toBeGreaterThanOrEqual(est);
    }));
  });

  test('pay.line.status_is_fold_of_events: terminal statuses accept no event; accepted pay never returns to submitted except a release of a never-accepted line', () => {
    const events = LINE_STATUSES;
    fc.assert(fc.property(fc.constantFrom(...LINE_STATUSES), fc.constantFrom(...events), fc.boolean(), (from: LineStatus, ev, accepted) => {
      const to = nextStatus(from, ev, accepted);
      if (TERMINAL_STATUSES.has(from) && !(from === 'paid' && ev === 'carried_forward')) expect(to).toBeNull();
      if (to === 'submitted') expect(from === 'held' && !accepted).toBe(true);
    }));
  });

  test('pay.c2.never_below_promised_amount: the accrued wind-down is at least the notice amount and at least the recomputation', () => {
    fc.assert(fc.property(fc.option(fc.bigInt({ min: 0n, max: 10_000_000n }), { nil: null }), fc.bigInt({ min: 0n, max: 10_000_000n }), (promised, recomputed) => {
      const plan = windDownAccrual(promised, recomputed);
      const total = plan.baseMinor + plan.topUpMinor;
      if (promised !== null) expect(total >= promised).toBe(true);
      expect(total >= recomputed).toBe(true);
    }));
  });

  test('CalculateWindDown is deterministic and grows with the shortfall', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 60 }), fc.integer({ min: 0, max: 60 }), fc.integer({ min: 0, max: 200_000 }), rate, (req, given, offer, r) => {
      const input = { mode: 'notice' as const, asOf: '2026-10-09T00:00:00Z', noticeDaysRequired: req, noticeDaysGiven: given, hoursReductionBps: null, expectedHoursRule: 'offer_hours' as const, expectedHoursRuleVersion: 1, offerSecondsPerWeek: offer, trailingSecondsPerWeek: 0, lockedRateMinor: r, lockedRateUnit: 'hour' as const, unitEstimateMinSeconds: null, unitEstimateMaxSeconds: null, currency: 'GBP' };
      const a = calculateWindDown(input);
      expect(calculateWindDown(input)).toEqual(a);
      expect(a.shortfallDays).toBe(Math.max(req - given, 0));
      const more = calculateWindDown({ ...input, noticeDaysGiven: Math.max(0, given - 1) });
      expect(more.amountMinor >= a.amountMinor).toBe(true);
    }));
  });

  test('lc_v1 is between the minimum and the cap whenever anything is late', () => {
    fc.assert(fc.property(fc.bigInt({ min: 1n, max: 10_000_000n }), fc.integer({ min: 1, max: 40 }), fc.integer({ min: 0, max: 500 }), fc.bigInt({ min: 0n, max: 5000n }), fc.integer({ min: 0, max: 5000 }), (amt, days, bps, min, capBps) => {
      const c = lateCredit(amt, days, { bpsPerBusinessDay: bps, minimumMinor: min, capBps });
      const cap = (amt * BigInt(capBps) + 5000n) / 10000n;
      expect(c <= cap).toBe(true);
      if (min <= cap) expect(c >= min).toBe(true);
    }));
  });

  test('business days are additive', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 400 }), fc.integer({ min: 0, max: 60 }), fc.integer({ min: 0, max: 60 }), (offset, a, b) => {
      const d0 = addDays('2026-01-01', offset);
      const d1 = addDays(d0, a);
      const d2 = addDays(d1, b);
      expect(businessDaysBetween(d0, d2, WEEKDAYS_ONLY)).toBe(businessDaysBetween(d0, d1, WEEKDAYS_ONLY) + businessDaysBetween(d1, d2, WEEKDAYS_ONLY));
    }));
  });

  test('pay.run.line_included_once: every payable line lands in at most one item and proposed items pay more than zero', () => {
    const line = fc.record({ id: fc.uuid(), p: fc.constantFrom('p1', 'p2', 'p3'), ccy: fc.constantFrom('GBP', 'USD'), debit: fc.boolean(), amt: fc.bigInt({ min: 1n, max: 100_000n }) });
    fc.assert(fc.property(fc.uniqueArray(line, { selector: (l) => l.id, maxLength: 30 }), (rows) => {
      const payee = (id: string): PayeeView => ({ practitionerId: id, status: 'active', taxReady: true, methods: [{ id: `m-${id}`, priority: 1, status: 'ready', eligibleFromAt: '2026-01-01T00:00:00Z', frozen: false, providerAccountId: 'pa', sourceCurrency: 'GBP' }] });
      const items = groupItems(rows.map((r) => ({ payLineId: r.id, practitionerId: r.p, currency: r.ccy, direction: r.debit ? 'debit' : 'credit', amountMinor: r.amt, lineType: r.debit ? 'adjustment_debit' : 'brief_time', ageCycles: 0 })), new Map(['p1', 'p2', 'p3'].map((p) => [p, payee(p)])), { sendAt: '2026-10-21T00:00:00Z', minimumPayoutMinor: 0n, minimumPayoutMaxCarryCycles: 2 });
      const seen = new Set<string>();
      for (const i of items) {
        expect(i.netMinor > 0n).toBe(true);
        expect(i.netMinor).toBe(i.creditMinor - i.debitMinor);
        for (const l of i.lines) {
          expect(seen.has(l.payLineId)).toBe(false);
          seen.add(l.payLineId);
        }
      }
    }));
  });

  test('statement net is gross plus credits minus debits, and held never reduces it', () => {
    const src = fc.record({ inRun: fc.boolean(), held: fc.boolean(), debit: fc.boolean(), amt: fc.bigInt({ min: 0n, max: 100_000n }), released: fc.boolean() });
    fc.assert(fc.property(fc.array(src, { maxLength: 30 }), (rows) => {
      const lines: StatementSourceLine[] = rows.map((r, i) => ({ payLineId: String(i), lineType: r.debit ? 'adjustment_debit' : 'brief_time', direction: r.debit ? 'debit' : 'credit', amountMinor: r.amt, workDateOn: '2026-10-01', engagementId: null, rateSource: 'rate_card', rateMinor: null, rateUnit: null, loggedSeconds: null, paidSeconds: null, capSeconds: null, estimateMinSeconds: null, estimateMaxSeconds: null, explanationCode: null, inRun: r.inRun, wasReleased: r.released, relatedStatementId: null, statusOutsideRun: r.inRun ? null : r.held ? 'held' : 'pending' }));
      const t = statementTotals(lines);
      expect(t.netMinor).toBe(t.grossMinor + t.creditsMinor - t.debitsMinor);
      const withoutHeld = statementTotals(lines.filter((l) => l.statusOutsideRun !== 'held'));
      expect(withoutHeld.netMinor).toBe(t.netMinor);
    }));
  });

  test('canonical JSON is independent of key order', () => {
    fc.assert(fc.property(fc.dictionary(fc.string({ maxLength: 6 }), fc.oneof(fc.integer(), fc.string(), fc.boolean(), fc.constant(null))), (obj) => {
      const reversed = Object.fromEntries(Object.entries(obj).reverse());
      expect(canonicalJson(reversed)).toBe(canonicalJson(obj));
      expect(JSON.parse(canonicalJson(obj))).toEqual(obj);
    }));
  });

  test('pay.c17 rate lookup: the chosen card always matches the query and none more specific is skipped', () => {
    const cardArb = fc.record({ id: fc.uuid(), fieldId: fc.constantFrom(null, 'f1', 'f2'), level: fc.constantFrom(null, 'practitioner', 'referee') });
    fc.assert(fc.property(fc.uniqueArray(cardArb, { selector: (c) => `${c.fieldId}|${c.level}`, maxLength: 9 }), fc.constantFrom('f1', 'f2', null), fc.constantFrom('practitioner', 'referee', null), (cs, field, level) => {
      const cards: RateCardRow[] = cs.map((c) => ({ id: c.id, paySubject: 'pairwise', fieldId: c.fieldId, level: c.level as RateCardRow['level'], payLocationGroup: 'global', rateUnit: 'hour', rateMinor: 100n, currency: 'GBP' }));
      const chosen = pickRateCard(cards, { paySubject: 'pairwise', fieldId: field, level: level as RateCardRow['level'], payLocationGroup: null });
      const exact = cards.find((c) => c.fieldId === field && c.level === level && field !== null && level !== null);
      if (exact) expect(chosen?.id).toBe(exact.id);
      if (chosen) {
        expect(chosen.fieldId === null || chosen.fieldId === field).toBe(true);
        expect(chosen.level === null || chosen.level === level).toBe(true);
      }
    }));
  });
});
