import { describe, expect, test } from 'vitest';
import { bpsOf, hourlyAmount, medianMinor } from '../../src/domain/money';
import { capSecondsFor, firstStatusFor, hourlyEquivalent, priceSession, priceUnits, type CardTerms } from '../../src/domain/pricing';
import { guardS, nextStatus, correctionRoute } from '../../src/domain/line-machine';
import { postingFor, orderForMove } from '../../src/domain/posting-rules';
import { amendmentEffect, calculateWindDown, windDownAccrual, type WindDownInputs } from '../../src/domain/wind-down';
import { addBusinessDays, businessDaysBetween, cyclesToOpen, lateCredit, previousBusinessDayOnOrBefore, w8benValidUntil, WEEKDAYS_ONLY } from '../../src/domain/schedule';
import { chooseMethod, groupItems, attemptPath, failureClassOf, runStatusAfterSend, type PayeeView } from '../../src/domain/runs';
import { statementLines, statementTotals, type StatementSourceLine } from '../../src/domain/statements';
import { matchReportLine, subledgerDiffs } from '../../src/domain/reconciliation';
import { forfeitBlocker, holdResolution, autoReleaseReason } from '../../src/domain/holds-disputes';
import { lintMethod, pickRateCard, placementsLoweredBy } from '../../src/domain/rate-lookup';
import { canonicalJson } from '../../src/domain/canonical';
import { renderTextPdf, validateW8ben, w8benBlocks } from '../../src/domain/documents';
import { methodPath, taxFormFor } from '../../src/domain/methods-tax';
import { payEmail } from '../../src/domain/s27';

const card: CardTerms = {
  rateCardId: 'c', rateMethodVersionId: 'v', rateMinor: 6000n, rateUnit: 'hour', currency: 'GBP', estimateMinSeconds: 2400,
  estimateMaxSeconds: 3000, capSeconds: null, overrunCapKind: 'multiple_of_estimate_max', overrunCapMultipleBps: 18000,
  protectedPremiumBps: 1500, unitOverrunRule: 'hourly_equivalent_to_cap',
};

describe('money (00 §7.1)', () => {
  test('pay.money.hourly_rounds_half_up', () => {
    expect(hourlyAmount(6000n, 1500)).toBe(2500n);
    expect(hourlyAmount(1n, 1800)).toBe(1n);
    expect(hourlyAmount(1n, 1799)).toBe(0n);
    expect(bpsOf(2500n, 1500)).toBe(375n);
    expect(medianMinor([5n, 1n, 3n, 9n])).toBe(3n);
  });
});

describe('pricing (C1, C3, C14)', () => {
  test('pay.c1.overrun_paid_to_cap: actual time paid up to the published cap', () => {
    expect(capSecondsFor(card, 3000)).toBe(5400);
    const p = priceSession({ subjectType: 'brief', paySubject: 'pairwise', creditedSeconds: 7200, estimateMinSeconds: null, estimateMaxSeconds: null, isProtected: false, card, snapshotRateMinor: null, lockedRateMinor: null, unitAmountMinor: null });
    expect(p.lines[0]?.paidSeconds).toBe(5400);
    expect(p.lines[0]?.amountMinor).toBe(hourlyAmount(6000n, 5400));
    expect(p.lines[0]?.explanationCode).toBe('paid_to_cap');
  });
  test('pay.c3.line_rate_never_below_locked_rate: priced at the higher of snapshot and lock', () => {
    const p = priceSession({ subjectType: 'brief', paySubject: 'pairwise', creditedSeconds: 1800, estimateMinSeconds: null, estimateMaxSeconds: null, isProtected: false, card, snapshotRateMinor: 5000n, lockedRateMinor: 7000n, unitAmountMinor: null });
    expect(p.lines[0]?.rateMinor).toBe(7000n);
    expect(p.rateBelowLock).toBe(true);
  });
  test('pay.c14.premium_line_accrued: protected work adds a premium on the base', () => {
    const p = priceSession({ subjectType: 'brief', paySubject: 'pairwise', creditedSeconds: 1800, estimateMinSeconds: null, estimateMaxSeconds: null, isProtected: true, card, snapshotRateMinor: null, lockedRateMinor: null, unitAmountMinor: null });
    expect(p.lines.map((l) => l.lineType)).toEqual(['brief_time', 'protected_premium']);
    expect(p.lines[1]?.amountMinor).toBe(450n);
  });
  test('review sessions accrue review_time; qualification accepted on accrual regardless of result (pay.c1.qualification_paid_regardless_of_result)', () => {
    const p = priceSession({ subjectType: 'review', paySubject: 'referee_review', creditedSeconds: 600, estimateMinSeconds: null, estimateMaxSeconds: null, isProtected: false, card, snapshotRateMinor: null, lockedRateMinor: null, unitAmountMinor: null });
    expect(p.lines[0]?.lineType).toBe('review_time');
    expect(firstStatusFor('qualification_time', 'on_acceptance')).toBe('accepted');
    expect(firstStatusFor('brief_time', 'on_acceptance')).toBe('submitted');
    expect(firstStatusFor('brief_time', 'on_submission')).toBe('accepted');
  });
  test('per-unit overrun top-up at the hourly equivalent to cap (W-01)', () => {
    const unit: CardTerms = { ...card, rateUnit: 'brief', rateMinor: 3000n, estimateMinSeconds: 1200, estimateMaxSeconds: 1800 };
    expect(hourlyEquivalent(3000n, 1200, 1800)).toBe(7200n);
    const p = priceSession({ subjectType: 'brief', paySubject: 'pairwise', creditedSeconds: 2700, estimateMinSeconds: null, estimateMaxSeconds: null, isProtected: false, card: unit, snapshotRateMinor: null, lockedRateMinor: null, unitAmountMinor: 3000n });
    expect(p.lines[0]?.lineType).toBe('overrun_top_up');
    expect(p.lines[0]?.amountMinor).toBe(hourlyAmount(7200n, 2700) - 3000n);
    expect(priceUnits(unit, 2, null, null).line.amountMinor).toBe(6000n);
  });
});

describe('line machine and guard S (17 §3.1)', () => {
  test('pay.line.status_is_fold_of_events: the transition table', () => {
    expect(nextStatus(null, 'accepted', true)).toBe('accepted');
    expect(nextStatus('held', 'accepted', false)).toBe('held');
    expect(nextStatus('held', 'released', false)).toBe('submitted');
    expect(nextStatus('held', 'released', true)).toBe('released');
    expect(nextStatus('paid', 'carried_forward', true)).toBe('carried_forward');
    expect(nextStatus('paid', 'superseded', true)).toBeNull();
    expect(nextStatus('included', 'held', true)).toBeNull();
  });
  test('pay.line.supersede_decrease_requires_guard_s', () => {
    expect(guardS({ status: 'accepted', originalMinor: 100n, replacementMinor: 90n, practitionerOwnCorrection: false, fraudFindingWithDr: false })).toEqual({ allowed: false, reason: 'decrease_needs_fraud_finding' });
    expect(guardS({ status: 'accepted', originalMinor: 100n, replacementMinor: 90n, practitionerOwnCorrection: true, fraudFindingWithDr: false }).allowed).toBe(true);
    expect(guardS({ status: 'held', originalMinor: 100n, replacementMinor: 200n, practitionerOwnCorrection: false, fraudFindingWithDr: false }).allowed).toBe(false);
    expect(correctionRoute('paid', false, true)).toBe('not_applied');
    expect(correctionRoute('paid', true, false)).toBe('adjustment_credit');
  });
});

describe('posting rules (17 §2.2.7)', () => {
  const line = { lineType: 'brief_time' as const, direction: 'credit' as const, practitionerId: 'p' };
  test('accrual, acceptance, hold, release, inclusion, payout, forfeiture', () => {
    expect(postingFor(line, { event: 'submitted', from: null, isAccepted: false })).toMatchObject({ entryType: 'accrual', debit: { code: '5010' }, credit: { code: '2010' } });
    expect(postingFor(line, { event: 'accepted', from: 'submitted', isAccepted: true })).toMatchObject({ debit: { code: '2010' }, credit: { code: '2020' } });
    expect(postingFor(line, { event: 'accepted', from: 'held', isAccepted: true })).toBeNull();
    expect(postingFor(line, { event: 'held', from: 'submitted', isAccepted: false })).toMatchObject({ debit: { code: '2010' }, credit: { code: '2030' } });
    expect(postingFor(line, { event: 'released', from: 'held', isAccepted: false })).toMatchObject({ credit: { code: '2010' } });
    expect(postingFor(line, { event: 'included', from: 'accepted', isAccepted: true })).toMatchObject({ debit: { code: '2020' }, credit: { code: '2040' } });
    expect(postingFor(line, { event: 'paid', from: 'included', isAccepted: true, providerAccountId: 'pa' })).toMatchObject({ debit: { code: '2040' }, credit: { code: '1030', providerAccountId: 'pa' } });
    expect(postingFor(line, { event: 'carried_forward', from: 'paid', isAccepted: true, providerAccountId: 'pa' })).toMatchObject({ entryType: 'payout_returned', debit: { code: '1020' }, credit: { code: '2020' } });
    expect(postingFor(line, { event: 'forfeited', from: 'held', isAccepted: true })).toMatchObject({ debit: { code: '2030' }, credit: { code: '5900' } });
  });
  test('debit lines move first when money leaves 2040', () => {
    const l = [{ direction: 'credit' as const, id: 1 }, { direction: 'debit' as const, id: 2 }];
    expect(orderForMove(l, 'paid').map((x) => x.id)).toEqual([2, 1]);
    expect(orderForMove(l, 'included').map((x) => x.id)).toEqual([1, 2]);
  });
});

describe('wind-down (C2)', () => {
  const base: WindDownInputs = {
    mode: 'notice', asOf: '2026-10-09T00:00:00Z', noticeDaysRequired: 14, noticeDaysGiven: 0, hoursReductionBps: null, expectedHoursRule: 'higher_of',
    expectedHoursRuleVersion: 1, offerSecondsPerWeek: 36000, trailingSecondsPerWeek: 20000, lockedRateMinor: 5600n, lockedRateUnit: 'hour',
    unitEstimateMinSeconds: null, unitEstimateMaxSeconds: null, currency: 'USD',
  };
  test('pay.c2.wind_down_accrued_for_short_notice: E-40 worked example 10 h/week × 2 weeks × $56/hr = $1,120', () => {
    const r = calculateWindDown(base);
    expect(r.shortfallDays).toBe(14);
    expect(r.amountMinor).toBe(112000n);
  });
  test('pay.c2.never_below_promised_amount', () => {
    expect(windDownAccrual(112000n, 100000n)).toEqual({ baseMinor: 112000n, topUpMinor: 0n, mismatch: true });
    expect(windDownAccrual(100000n, 112000n)).toEqual({ baseMinor: 100000n, topUpMinor: 12000n, mismatch: true });
    expect(amendmentEffect(100n, 50n, false)).toEqual({ kind: 'none' });
    expect(amendmentEffect(100n, 50n, true)).toEqual({ kind: 'supersede', newMinor: 50n });
  });
});

describe('schedule and late credit (D-25, D-28)', () => {
  test('business days and pay day', () => {
    expect(businessDaysBetween('2026-10-16', '2026-10-21', WEEKDAYS_ONLY)).toBe(3);
    expect(addBusinessDays('2026-10-16', 3, WEEKDAYS_ONLY)).toBe('2026-10-21');
    expect(previousBusinessDayOnOrBefore('2026-10-18', WEEKDAYS_ONLY)).toBe('2026-10-16');
  });
  test('pay.open_cycles keeps the horizon of contiguous bi-weekly cycles', () => {
    const p = { cadence: 'biweekly' as const, anchorCutoffAt: '2026-10-16T17:00:00Z', payDayOffsetBusinessDays: 3, sendTimeLocal: '00:00', horizon: 6 };
    const c = cyclesToOpen('2026-10-09T10:00:00Z', null, 0, p, WEEKDAYS_ONLY);
    expect(c).toHaveLength(6);
    expect(c[0]?.cutoffAt).toBe('2026-10-16T17:00:00.000Z');
    expect(c[0]?.scheduledPayOn).toBe('2026-10-21');
    expect(c[1]?.periodStartAt).toBe(c[0]?.cutoffAt);
    expect(cyclesToOpen('2026-10-09T10:00:00Z', c[5]?.cutoffAt ?? null, 6, p, WEEKDAYS_ONLY)).toHaveLength(0);
  });
  test('pay.c5.late_credit_auto_issued: lc_v1 with minimum and cap', () => {
    const p = { bpsPerBusinessDay: 100, minimumMinor: 500n, capBps: 1000 };
    expect(lateCredit(100000n, 2, p)).toBe(2000n);
    expect(lateCredit(10000n, 1, p)).toBe(500n);
    expect(lateCredit(100000n, 30, p)).toBe(10000n);
    expect(lateCredit(100000n, 0, p)).toBe(0n);
    expect(w8benValidUntil('2026-10-09T10:00:00Z')).toBe('2029-12-31');
  });
});

describe('runs (17 §4.3, §4.5)', () => {
  const payee: PayeeView = { practitionerId: 'p', status: 'active', taxReady: true, methods: [{ id: 'm1', priority: 1, status: 'ready', eligibleFromAt: '2026-10-01T00:00:00Z', frozen: false, providerAccountId: 'pa', sourceCurrency: 'GBP' }] };
  const rules = { sendAt: '2026-10-21T00:00:00Z', minimumPayoutMinor: 0n, minimumPayoutMaxCarryCycles: 2 };
  test('items group by practitioner and currency; debit offsets that would zero the net wait', () => {
    const items = groupItems([
      { payLineId: 'a', practitionerId: 'p', currency: 'GBP', direction: 'credit', amountMinor: 1000n, lineType: 'brief_time', ageCycles: 0 },
      { payLineId: 'b', practitionerId: 'p', currency: 'GBP', direction: 'debit', amountMinor: 1500n, lineType: 'adjustment_debit', ageCycles: 0 },
    ], new Map([['p', payee]]), rules);
    expect(items).toHaveLength(1);
    expect(items[0]?.netMinor).toBe(1000n);
    expect(items[0]?.lines.map((l) => l.payLineId)).toEqual(['a']);
  });
  test('pay.payout_method.change_hold_respected: a recent change waits, the backup pays', () => {
    const recent = { ...payee.methods[0]!, eligibleFromAt: '2026-10-22T00:00:00Z' };
    expect(chooseMethod([recent], rules.sendAt).reason).toBe('method_change_hold');
    expect(chooseMethod([recent, { ...payee.methods[0]!, id: 'm2', priority: 2 }], rules.sendAt).method?.id).toBe('m2');
    expect(chooseMethod([], rules.sendAt).reason).toBe('no_ready_method');
  });
  test('attempt paths apply out-of-order provider events in order', () => {
    expect(attemptPath('submitting', 'paid')).toEqual(['submitted', 'in_transit', 'paid']);
    expect(attemptPath('unknown', 'in_transit')).toEqual(['submitted', 'in_transit']);
    expect(attemptPath('paid', 'submitted')).toBeNull();
    expect(failureClassOf('invalid_account')).toBe('practitioner_action');
    expect(runStatusAfterSend(['in_transit', 'failed', 'excluded'])).toBe('partially_failed');
  });
});

describe('statements (C5, C6)', () => {
  const l = (id: string, over: Partial<StatementSourceLine>): StatementSourceLine => ({
    payLineId: id, lineType: 'brief_time', direction: 'credit', amountMinor: 1000n, workDateOn: '2026-10-01', engagementId: 'e1', rateSource: 'rate_card',
    rateMinor: 6000n, rateUnit: 'hour', loggedSeconds: 600, paidSeconds: 600, capSeconds: null, estimateMinSeconds: null, estimateMaxSeconds: null,
    explanationCode: null, inRun: true, wasReleased: false, relatedStatementId: null, statusOutsideRun: null, ...over,
  });
  test('net = gross + credits − debits; held is shown, never deducted', () => {
    const t = statementTotals([l('a', {}), l('b', { lineType: 'late_credit', amountMinor: 200n }), l('c', { inRun: false, statusOutsideRun: 'held', amountMinor: 500n }), l('d', { direction: 'debit', lineType: 'adjustment_debit', amountMinor: 100n })]);
    expect(t).toEqual({ grossMinor: 1000n, creditsMinor: 200n, heldMinor: 500n, debitsMinor: 100n, netMinor: 1100n });
    const rows = statementLines([l('z', { engagementId: null, lineType: 'qualification_time' }), l('a', {})]);
    expect(rows.map((r) => r.presentation_group)).toEqual(['e1', 'qualification_and_training']);
    expect(rows[0]?.rate_unit).toBe('hour');
  });
});

describe('reconciliation, holds, rates, documents', () => {
  test('pay.recon.every_sent_attempt_matched_or_excepted: provider ref then our reference', () => {
    const attempts = [{ id: 'a1', typedId: 'pyt_X', providerTransferRef: 'tr_1', providerPayoutRef: null, amountMinor: 100n, currency: 'GBP', status: 'in_transit', inTransitAt: '2026-10-21T01:00:00Z', payRunItemId: 'i' }];
    const base = { id: 'r', externalId: 'txn', entryType: 'transfer' as const, direction: 'debit' as const, amountMinor: 100n, feeMinor: 0n, currency: 'GBP', providerObjectRef: 'tr_1', ourReference: null, occurredAt: '2026-10-21T01:00:00Z' };
    expect(matchReportLine(base, attempts)).toMatchObject({ kind: 'match', method: 'provider_ref', mismatch: null });
    expect(matchReportLine({ ...base, providerObjectRef: null, ourReference: 'pyt_X', amountMinor: 99n }, attempts)).toMatchObject({ kind: 'match', mismatch: 'amount_mismatch' });
    expect(matchReportLine({ ...base, providerObjectRef: 'tr_9' }, attempts)).toEqual({ kind: 'fuzzy', attemptId: 'a1' });
    expect(subledgerDiffs([{ practitionerId: 'p', currency: 'GBP', code: '2020', balanceMinor: 5n }], [{ practitionerId: 'p', currency: 'GBP', code: '2020', sumMinor: 5n }])).toEqual([]);
  });
  test('pay.c5.forfeit_requires_appeal_decision', () => {
    expect(forfeitBlocker({ fraudFindingCoversLines: true, fraudFindingReversed: false, upheldAppealCoversLines: false, secondApproverDistinct: true })).toBe('appeal_pending');
    expect(forfeitBlocker({ fraudFindingCoversLines: false, fraudFindingReversed: false, upheldAppealCoversLines: true, secondApproverDistinct: true })).toBe('fraud_finding');
    expect(holdResolution([{ status: 'released', forfeited: false }, { status: 'forfeited', forfeited: true }])).toBe('partly_forfeited');
    expect(autoReleaseReason({ status: 'active', basisType: 'ts_case', basisClosedWithoutFinding: false, activatedAt: '2026-10-01T00:00:00Z', linkedToAccountReview: false, slaBreached: false, renewedOnce: false, now: '2026-10-02T01:00:00Z', maxUnnotifiedHours: 24 })).toBe('unnotified');
  });
  test('rate card precedence and C3 simulation (pay.c3.method_publish_cannot_lower_placements)', () => {
    const cards = [
      { id: 'all', paySubject: 'pairwise' as const, fieldId: null, level: null, payLocationGroup: 'global', rateUnit: 'hour' as const, rateMinor: 5000n, currency: 'GBP' },
      { id: 'field', paySubject: 'pairwise' as const, fieldId: 'f', level: null, payLocationGroup: 'global', rateUnit: 'hour' as const, rateMinor: 6000n, currency: 'GBP' },
    ];
    expect(pickRateCard(cards, { paySubject: 'pairwise', fieldId: 'f', level: 'referee', payLocationGroup: null })?.id).toBe('field');
    expect(pickRateCard(cards, { paySubject: 'pairwise', fieldId: 'g', level: null, payLocationGroup: null })?.id).toBe('all');
    expect(placementsLoweredBy(cards, [{ placementId: 'pl', query: { paySubject: 'pairwise', fieldId: 'g', level: null, payLocationGroup: null }, lockedRateMinor: 5500n }])).toEqual(['pl']);
    expect(lintMethod({ overrunCapKind: 'multiple_of_estimate_max', bodyText: 'Earn up to £90', cards: cards.map((c) => ({ ...c, capSeconds: null })) }).map((i) => i.code)).toEqual(['up_to_wording']);
  });
  test('canonical JSON sorts keys and refuses floats', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'] })).toBe('{"a":[true,null,"x"],"b":1}');
    expect(() => canonicalJson({ a: 1.5 })).toThrow();
  });
  test('W-8BEN renders from what was typed; the PDF is deterministic', () => {
    const w = { name: 'Sample Person', countryOfCitizenship: 'India', permanentAddress: '1 Sample Road, Pune', mailingAddress: null, usTin: null, foreignTin: 'SAMPLE123', foreignTinNotRequired: false, referenceNumber: null, dateOfBirth: '1990-01-01', treatyCountry: null, treatyArticle: null, treatyRateBps: null, treatyIncomeType: null, signatureName: 'Sample Person', signedOn: '2026-10-09' };
    expect(validateW8ben(w)).toEqual([]);
    expect(validateW8ben({ ...w, signatureName: 'Other' })).toEqual(['signatureName']);
    const a = renderTextPdf('W-8BEN', w8benBlocks(w, { practitionerRef: 'prc_X', documentVersion: 'w8ben-2021-10' }));
    const b = renderTextPdf('W-8BEN', w8benBlocks(w, { practitionerRef: 'prc_X', documentVersion: 'w8ben-2021-10' }));
    expect(new TextDecoder().decode(a).startsWith('%PDF-1.4')).toBe(true);
    expect(a).toEqual(b);
  });
  test('payee status walks through verifying; tax form per payee', () => {
    expect(methodPath('pending_setup', 'ready')).toEqual(['verifying', 'ready']);
    expect(methodPath('ready', 'ready')).toEqual([]);
    expect(taxFormFor('US', 'stripe_connect').formType).toBe('w9');
    expect(taxFormFor('IN', 'stripe_global_payouts')).toEqual({ formType: 'w8ben', collectedVia: 'in_app' });
  });
  test('S-27 pieces carry typed facts and their gates', () => {
    const d = payEmail({ kind: 'delayed', period: '1–14 Oct', originalOn: '2026-10-21', newOn: '2026-10-22', reasonKey: 'S-27.reason.provider_outage', credit: '£12.00', statusUrl: null });
    expect(d.id).toBe('27.3');
    expect(d.immediate).toBe(true);
    expect(d.gates).toContain('C5');
    expect(d.facts.map((f) => f.labelKey)).toContain('S-27.facts.compensation');
  });
});
