import { describe, expect, test } from 'vitest';
import { amendmentWorsens, batchStatusAfter, defaultEndOn, noticeKind, requiresSecondApprover, shortfallDays, windDownUsable } from '../../src/domain/endings';
import { availabilityFactorBps, checkIntakeDecision, computeForecast, expectedAdmissionOn, fieldHours, hasMeasuredAvailability, hasSlipped, isoWeekOf, needsPipelineOnlyFraction, publishedWait, scheduleNotifications, waitlistOrder, weekStart, type ForecastParameters } from '../../src/domain/intake';
import { applyOverrides, canTransition, changedFields, checkTermsForSend, missingSkipReasons, namesMatch, offerTermsSchema, paysLess, placesAvailable, revisionWorsens } from '../../src/domain/offers';
import { hoursReductionNeedsNotice, isReady, laterStart, onboardingSummary, planOnboarding, plannedEndNoticeDue, rateRaiseAllowed, unlockedBy } from '../../src/domain/placements';
import { attributionAllowed, referralCanMove, referralCodeFrom, subscribeOutcome, underMonthlyCap } from '../../src/domain/referrals';
import { addDays } from '../../src/domain/matching';
import { STANDARD, terms } from '../fixtures/domain';

const params: ForecastParameters = { horizonWeeks: 8, lookaheadWeeks: 4, pipelineOnlyPlacesFractionBps: 5_000, availabilityFactorFloorBps: 3_000, availabilityFactorDefaultBps: 7_000, availabilityFactorMinN: 3 };
const H = 3600;
const weeks = (sow: number[], pipe: number[] = []) => sow.map((s, i) => ({ weekOn: addDays('2026-10-12', 7 * i), signedSowSeconds: s, pipelineWeightedSeconds: pipe[i] ?? 0 }));

describe('Work-First Intake forecast (wfi-1.0, 14 §4.2)', () => {
  test('staffing.no_forecast_forces_waitlist_only: no SOW and no pipeline gives `none` and opening is refused', () => {
    const f = computeForecast({ weeks: weeks([0, 0]), members: [], medianWorkedWeeklySeconds: null, weeklyDepartureRateBps: 0, admittedCount: 0 }, params);
    expect(f).toEqual({ status: 'none', weeks: [], placesRecommended: 0 });
    expect(checkIntakeDecision({ target: 'open', placesSet: 1, placesRecommended: 0, forecastStatus: 'none', idlePractitionersN: 0, idleOverrideReason: null, actorId: 'a', secondApproverId: null, hasReason: true })).toBe('forecast_not_current');
  });

  test('places follow uncovered demand over the median hours per active member', () => {
    const members = [{ declaredWeeklySeconds: 10 * H, availableFromOn: null, pausedUntil: null, actualOverDeclaredBps: null }];
    const f = computeForecast({ weeks: weeks([100 * H, 100 * H, 100 * H, 100 * H]), members, medianWorkedWeeklySeconds: 10 * H, weeklyDepartureRateBps: 0, admittedCount: 1 }, params);
    expect(f.status).toBe('current');
    // capacity = 10h × 0.70 = 7h; (100 − 7) / 10 = 9 places.
    expect(f.weeks[0]?.newPlacesForecast).toBe(9);
    expect(f.placesRecommended).toBe(9);
  });

  test('pipeline-only demand counts at the configured fraction', () => {
    const f = computeForecast({ weeks: weeks([0], [100 * H]), members: [], medianWorkedWeeklySeconds: 10 * H, weeklyDepartureRateBps: 0, admittedCount: 0 }, params);
    expect(f.weeks[0]?.pipelineWeightedSeconds).toBe(50 * H);
    expect(f.weeks[0]?.newPlacesForecast).toBe(5);
  });

  test('an empty panel recommends no places rather than the gap in seconds', () => {
    // Regression: h_med fell back to `Math.max(1, …)` = one second on a panel with no worked history and no
    // declared member hours, so N(w) = (D − C) ÷ 1 was the gap in SECONDS. The seeded world's 20 hours a week
    // of signed demand recommended 72,000 places. §4.2 fails closed: no basis for h_med, no basis for places.
    const f = computeForecast({ weeks: weeks([20 * H]), members: [], medianWorkedWeeklySeconds: null, weeklyDepartureRateBps: 0, admittedCount: 0 }, params);
    expect(f.status).toBe('current');
    expect(f.weeks[0]?.signedSowSeconds).toBe(20 * H);
    expect(f.weeks[0]?.medianWeeklySecondsPerActive).toBeNull();
    expect(f.weeks[0]?.newPlacesForecast).toBe(0);
    expect(f.placesRecommended).toBe(0);
    // And the documented way past a zero recommendation is a second approver, not a fabricated h_med.
    const d = { target: 'open' as const, placesSet: 8, placesRecommended: 0, forecastStatus: 'current' as const, idlePractitionersN: 0, idleOverrideReason: null, actorId: 'a', hasReason: true };
    expect(checkIntakeDecision({ ...d, secondApproverId: null })).toBe('second_approver_required');
    expect(checkIntakeDecision({ ...d, secondApproverId: 'b' })).toBeNull();
  });

  test('a parameter with no decided value is refused, never assumed', () => {
    // `C7.pipeline_only_places_fraction`, `staffing.availability_factor_floor_bps` and `_min_n` are deliberately
    // unseeded. The caller reads each only on the branch that needs it; claiming a branch without the value is
    // a caller bug, and must not silently become a number nobody decided.
    const pipelineOnly = { weeks: weeks([0], [100 * H]), members: [], medianWorkedWeeklySeconds: 10 * H, weeklyDepartureRateBps: 0, admittedCount: 0 };
    expect(needsPipelineOnlyFraction(pipelineOnly.weeks)).toBe(true);
    expect(() => computeForecast(pipelineOnly, { ...params, pipelineOnlyPlacesFractionBps: null })).toThrow(RangeError);
    // Signed demand never needs the fraction, so an unset one does not stop a forecast.
    expect(needsPipelineOnlyFraction(weeks([10 * H], [100 * H]))).toBe(false);
    expect(computeForecast({ ...pipelineOnly, weeks: weeks([10 * H]) }, { ...params, pipelineOnlyPlacesFractionBps: null }).status).toBe('current');

    const m = (bps: number | null) => ({ declaredWeeklySeconds: H, availableFromOn: null, pausedUntil: null, actualOverDeclaredBps: bps });
    expect(hasMeasuredAvailability([m(null), m(null)])).toBe(false);
    expect(availabilityFactorBps([m(null)], { ...params, availabilityFactorFloorBps: null, availabilityFactorMinN: null })).toBe(7_000);
    expect(hasMeasuredAvailability([m(null), m(9_000)])).toBe(true);
    expect(() => availabilityFactorBps([m(9_000)], { ...params, availabilityFactorMinN: null })).toThrow(RangeError);
  });

  test('availability factor: default below the minimum history, clamped to the floor and 1', () => {
    const m = (bps: number | null) => ({ declaredWeeklySeconds: H, availableFromOn: null, pausedUntil: null, actualOverDeclaredBps: bps });
    expect(availabilityFactorBps([m(9_000), m(null)], params)).toBe(7_000);
    expect(availabilityFactorBps([m(1_000), m(1_000), m(1_000)], params)).toBe(3_000);
    expect(availabilityFactorBps([m(12_000), m(12_000), m(12_000)], params)).toBe(10_000);
  });

  test('expected admission: within remaining places this week, then the first week the forecast covers, else null', () => {
    const f = { status: 'current' as const, placesRecommended: 3, weeks: [1, 2, 3].map((c, i) => ({ weekOn: '', horizonWeek: i + 1, signedSowSeconds: 0, pipelineWeightedSeconds: 0, capacitySeconds: 0, availabilityFactorBps: 0, medianWeeklySecondsPerActive: 1, newPlacesForecast: 0, cumulativePlaces: c })) };
    expect(weekStart('2026-10-09')).toBe('2026-10-05');
    expect(expectedAdmissionOn(1, 1, f, '2026-10-09')).toBe('2026-10-05');
    expect(expectedAdmissionOn(3, 1, f, '2026-10-09')).toBe('2026-10-19');
    expect(expectedAdmissionOn(10, 1, f, '2026-10-09')).toBeNull();
  });

  test('slip notices and the waitlist order', () => {
    expect(hasSlipped(null, '2026-12-01', 7)).toBe(false);
    expect(hasSlipped('2026-11-01', null, 7)).toBe(true);
    expect(hasSlipped('2026-11-01', '2026-11-08', 7)).toBe(false);
    expect(hasSlipped('2026-11-01', '2026-11-09', 7)).toBe(true);
    const ms = [
      { membershipId: 'b', waitlistedAt: '2026-01-02', subFieldIds: [] },
      { membershipId: 'a', waitlistedAt: '2026-01-03', subFieldIds: ['gap'] },
      { membershipId: 'c', waitlistedAt: '2026-01-01', subFieldIds: [] },
    ];
    expect(waitlistOrder(ms, 'first_come', ['gap']).map((m) => m.membershipId)).toEqual(['c', 'b', 'a']);
    expect(waitlistOrder(ms, 'sub_field_need', ['gap']).map((m) => m.membershipId)).toEqual(['a', 'c', 'b']);
  });

  test('intake decision guards (§3.1)', () => {
    const base = { target: 'open' as const, placesSet: 2, placesRecommended: 3, forecastStatus: 'current' as const, idlePractitionersN: 0, idleOverrideReason: null, actorId: 'a', secondApproverId: null, hasReason: true };
    expect(checkIntakeDecision(base)).toBeNull();
    expect(checkIntakeDecision({ ...base, hasReason: false })).toBe('reason_required');
    expect(checkIntakeDecision({ ...base, placesSet: 5 })).toBe('second_approver_required');
    expect(checkIntakeDecision({ ...base, placesSet: 5, secondApproverId: 'a' })).toBe('second_approver_required');
    expect(checkIntakeDecision({ ...base, placesSet: 5, secondApproverId: 'b' })).toBeNull();
    expect(checkIntakeDecision({ ...base, idlePractitionersN: 2, idleOverrideReason: 'too short' })).toBe('idle_override_reason_required');
    expect(checkIntakeDecision({ ...base, target: 'waitlist_only', placesSet: 1 })).toBe('places_invalid');
  });

  test('waitlist emails respect the daily budget, oldest confirmation first', () => {
    const subs = [{ id: 3, confirmedAt: '2026-10-03' }, { id: 1, confirmedAt: '2026-10-01' }, { id: 2, confirmedAt: '2026-10-02' }];
    expect(scheduleNotifications(subs, 2, '2026-10-09', { '2026-10-09': 1 }).map((x) => `${x.sub.id}@${x.day}`)).toEqual(['1@2026-10-09', '2@2026-10-10', '3@2026-10-10']);
    expect(() => scheduleNotifications(subs, 0, '2026-10-09')).toThrow(RangeError);
  });

  test('ISO weeks and field hours', () => {
    expect(isoWeekOf('2026-01-01')).toBe('2026-W01');
    expect(isoWeekOf('2027-01-01')).toBe('2026-W53');
    const r = fieldHours([{ engagementId: 'e1', isoWeek: '2026-W40', workedSeconds: 20 * H, practitioners: 2 }, { engagementId: 'x', isoWeek: '2026-W40', workedSeconds: 99, practitioners: 1 }], new Set(['e1']));
    expect(r.byWeek.get('2026-W40')).toBe(20 * H);
    expect(r.medianPerActive).toBe(10 * H);
  });

  test('published wait is never earlier than computed', () => {
    expect(publishedWait('2026-11-01', '2026-10-01')).toBe('2026-11-01');
    expect(publishedWait('2026-11-01', '2026-12-01')).toBe('2026-12-01');
    expect(publishedWait(null, null)).toBeNull();
  });
});

describe('offers (14 §3.9, §4.6, §4.7)', () => {
  const listing = { monitoringPolicy: 'output_only_work_log' as const, proctoringDisclosureRef: null, rateCard: { rateCardId: 'rc', amountMinor: '6000', currency: 'GBP', unit: 'hour' as const } };

  test('the fixture is a valid OfferTerms v1 snapshot', () => {
    expect(offerTermsSchema.safeParse(terms()).success).toBe(true);
  });

  test('staffing.offer_requires_sector_label', () => {
    expect(checkTermsForSend(terms({ engagement: { ...terms().engagement, sectorLabel: '  ' } }), listing, 7)).toBe('sector_label_required');
  });
  test('staffing.offer_monitoring_matches_listing', () => {
    expect(checkTermsForSend(terms({ monitoring: { policy: 'client_proctoring', proctoringDisclosureRef: 'x' } }), listing, 7)).toBe('monitoring_not_on_listing');
  });
  test('staffing.offer_rate_not_below_rate_card', () => {
    expect(checkTermsForSend(applyOverrides(terms(), { rateAmountMinor: '5999' }), listing, 7)).toBe('rate_below_rate_card');
    expect(checkTermsForSend(applyOverrides(terms(), { rateAmountMinor: '6500' }), listing, 7)).toBeNull();
    expect(checkTermsForSend(terms({ rate: { ...terms().rate, currency: 'USD' } }), listing, 7)).toBe('rate_below_rate_card');
  });
  test('notice below the minimum is refused; overrides never shorten notice', () => {
    expect(checkTermsForSend(terms(), listing, 30)).toBe('notice_below_minimum');
    expect(applyOverrides(terms(), { noticeDays: 3 }).ending.noticeDays).toBe(14);
  });

  test('staffing.offer_pays_less_label_mandatory: the latest same-field, same-unit placement in the lookback is compared', () => {
    const hist = [
      { placementId: 'old', fieldId: 'f', rateUnit: 'hour' as const, currency: 'GBP', lockedRateMinor: '9000', endedOn: '2025-01-01', lockedAt: '2024-06-01' },
      { placementId: 'recent', fieldId: 'f', rateUnit: 'hour' as const, currency: 'GBP', lockedRateMinor: '6500', endedOn: null, lockedAt: '2026-06-01' },
      { placementId: 'other', fieldId: 'g', rateUnit: 'hour' as const, currency: 'GBP', lockedRateMinor: '99999', endedOn: null, lockedAt: '2026-09-01' },
    ];
    expect(paysLess(terms(), 'f', hist, '2026-10-09', 180)).toEqual({ paysLess: true, comparedPlacementId: 'recent', comparedRateMinor: '6500' });
    expect(paysLess(terms(), 'h', hist, '2026-10-09', 180).paysLess).toBe(false);
  });

  test('staffing.offer_revision_never_lowers_terms', () => {
    const t = terms();
    expect(revisionWorsens(t, applyOverrides(t, { rateAmountMinor: '7000' }))).toBeNull();
    expect(revisionWorsens(t, { ...t, rate: { ...t.rate, amountMinor: '5000' } })).toBe('rate');
    expect(revisionWorsens(t, { ...t, ending: { ...t.ending, noticeDays: 7 } })).toBe('ending.noticeDays');
    expect(revisionWorsens(t, { ...t, documents: [] })).toBe('documents.engagement_terms');
    expect(changedFields(t, applyOverrides(t, { rateAmountMinor: '7000' }))).toEqual(['rate.amountMinor']);
  });

  test('staffing.offers_never_exceed_places and the status machine', () => {
    expect(placesAvailable(3, 2, 1)).toBe(true);
    expect(placesAvailable(3, 2, 2)).toBe(false);
    expect(canTransition('sent', 'accepted')).toBe(true);
    expect(canTransition('declined', 'sent')).toBe(false);
  });

  test('skipping a higher-ranked candidate needs a reason (F7)', () => {
    const cands = [{ matchCandidateId: 'a', rankPosition: 1, status: 'proposed' }, { matchCandidateId: 'b', rankPosition: 2, status: 'proposed' }, { matchCandidateId: 'c', rankPosition: 3, status: 'proposed' }];
    expect(missingSkipReasons(cands, new Set(['c']), new Map([['b', 'MATCH-SKIP/other_with_note']]))).toEqual(['a']);
    expect(missingSkipReasons(cands, new Set(['a']), new Map())).toEqual([]);
  });

  test('typed signature name matches the legal name ignoring case, spacing and accents', () => {
    expect(namesMatch('  sample  RENÉE practitioner', 'Sample Renee Practitioner')).toBe(true);
    expect(namesMatch('', '')).toBe(false);
    expect(namesMatch('Sample Other', 'Sample Renee')).toBe(false);
  });
});

describe('placements (14 §3.10, §3.11, §4.8)', () => {
  const facts = { signedAt: '2026-10-09T10:00:00Z', identityVerifiedOn: null, requiresIdentityVerification: true, requiresClientChecks: false, restrictedTier: false, mfaEnrolledOn: null, standardVersionId: STANDARD, trainedOn: null, requiresCalibration: true, calibratedOn: null, payoutReadyOn: null };

  test('onboarding order, locks and reuse', () => {
    const steps = planOnboarding(facts);
    expect(steps.map((s) => `${s.kind}:${s.status}`)).toEqual([
      'documents:done', 'verification:not_started', 'client_checks:not_required', 'mfa:not_required', 'standards_training:locked', 'calibration:locked', 'pay_setup:not_started',
    ]);
    const reused = planOnboarding({ ...facts, identityVerifiedOn: '2026-01-01', trainedOn: '2026-02-01' });
    expect(reused.find((s) => s.kind === 'standards_training')?.status).toBe('reused');
    expect(reused.find((s) => s.kind === 'calibration')?.status).toBe('not_started');
    expect(unlockedBy('verification')).toBe('standards_training');
  });

  test('ready only when before-first-brief steps are satisfied and the start date has come; pay setup does not block', () => {
    const steps = planOnboarding({ ...facts, identityVerifiedOn: '2026-01-01', trainedOn: '2026-02-01', calibratedOn: '2026-03-01' });
    expect(isReady(steps, '2026-10-09', '2026-10-09')).toBe(true);
    expect(isReady(steps, '2026-10-10', '2026-10-09')).toBe(false);
    expect(isReady(planOnboarding(facts), '2026-10-01', '2026-10-09')).toBe(false);
    expect(onboardingSummary([{ status: 'done', isPaid: false, estimateMaxSeconds: 60 }, { status: 'not_started', isPaid: true, estimateMaxSeconds: 600 }, { status: 'not_required', isPaid: false, estimateMaxSeconds: 999 }])).toEqual({ done: 1, total: 2, leftSeconds: 600, paidSeconds: 600 });
  });

  test('staffing.placement_rate_never_decreases (domain half), hours reductions and postponements', () => {
    expect(rateRaiseAllowed('6000', '6001')).toBe(true);
    expect(rateRaiseAllowed('6000', '6000')).toBe(false);
    expect(rateRaiseAllowed('6000', '5999')).toBe(false);
    expect(hoursReductionNeedsNotice(20 * H, 15 * H, 2_000)).toBe(true);
    expect(hoursReductionNeedsNotice(20 * H, 17 * H, 2_000)).toBe(false);
    expect(laterStart('2026-11-02', '2026-10-01')).toBe('2026-11-02');
    expect(plannedEndNoticeDue('2026-10-20', 14, '2026-10-09')).toBe(true);
    expect(plannedEndNoticeDue(null, 14, '2026-10-09')).toBe(false);
  });
});

describe('endings (14 §3.12, §4.10)', () => {
  test('default end date, shortfall and kind', () => {
    expect(defaultEndOn('2026-10-09', 14)).toBe('2026-10-23');
    expect(shortfallDays(14, '2026-10-09', '2026-10-16')).toBe(7);
    expect(shortfallDays(14, '2026-10-09', '2026-10-30')).toBe(0);
    expect(noticeKind('ENG-END/client_paused', 'active', 7, '2026-10-09', '2026-10-16')).toBe('early_end');
    expect(noticeKind('ENG-END/client_paused', 'active', 14, '2026-10-09', '2026-10-09')).toBe('immediate_stop');
    expect(noticeKind('ENG-END/client_paused', 'onboarding', 0, '2026-10-09', '2026-10-30')).toBe('cancel_before_start');
    expect(noticeKind('ENG-END/practitioner_request', 'active', 0, '2026-10-09', '2026-10-30')).toBe('practitioner_request');
  });

  test('two-person rule: quality, any shortfall, or a total at the finance threshold', () => {
    expect(requiresSecondApprover([{ shortfallDays: 0 }], 'ENG-END/quality', 0n, 100n)).toBe(true);
    expect(requiresSecondApprover([{ shortfallDays: 1 }], 'ENG-END/client_paused', 0n, 100n)).toBe(true);
    expect(requiresSecondApprover([{ shortfallDays: 0 }], 'ENG-END/client_paused', 100n, 100n)).toBe(true);
    expect(requiresSecondApprover([{ shortfallDays: 0 }], 'ENG-END/client_paused', 99n, 100n)).toBe(false);
  });

  test('staffing.ending_amendment_never_worsens_terms', () => {
    expect(amendmentWorsens('2026-10-30', '2026-10-29', 100n, 100n)).toBe(true);
    expect(amendmentWorsens('2026-10-30', '2026-11-30', 100n, 99n)).toBe(true);
    expect(amendmentWorsens('2026-10-30', '2026-11-30', 100n, 100n)).toBe(false);
  });

  test('staffing.ending_notice_fails_closed_without_wind_down (domain half)', () => {
    expect(windDownUsable(7, 0n, 'h')).toBe(false);
    expect(windDownUsable(7, 100n, null)).toBe(false);
    expect(windDownUsable(7, 100n, 'h')).toBe(true);
    expect(windDownUsable(0, 0n, null)).toBe(true);
    expect(batchStatusAfter(['issued', 'blocked'])).toBe('partially_blocked');
    expect(batchStatusAfter(['issued', 'pending'])).toBe('issuing');
    expect(batchStatusAfter(['issued'])).toBe('issued');
  });
});

describe('referrals and the waitlist (14 §3.4, §3.14, §3.15)', () => {
  test('attribution: first touch, never self, within the window', () => {
    const base = { invitedAt: '2026-10-01T00:00:00Z', now: '2026-10-09T00:00:00Z', windowDays: 30, referrerPractitionerId: 'a', inviteePractitionerId: 'b', alreadyAttributed: false };
    expect(attributionAllowed(base)).toBe(true);
    expect(attributionAllowed({ ...base, inviteePractitionerId: 'a' })).toBe(false);
    expect(attributionAllowed({ ...base, alreadyAttributed: true })).toBe(false);
    expect(attributionAllowed({ ...base, now: '2026-11-01T00:00:00Z' })).toBe(false);
    expect(underMonthlyCap(4, 5)).toBe(true);
    expect(underMonthlyCap(5, 5)).toBe(false);
  });

  test('referral status machine and codes', () => {
    expect(referralCanMove('invited', 'signed_up')).toBe(true);
    expect(referralCanMove('qualified', 'started')).toBe(false);
    expect(referralCodeFrom(new Uint8Array([0, 0, 0, 0, 0, 0, 0]))).toBe('0000000000');
    expect(referralCodeFrom(new Uint8Array([255, 255, 255, 255, 255, 255, 255]))).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/);
  });

  test('subscription outcomes', () => {
    expect(subscribeOutcome(null)).toBe('new');
    expect(subscribeOutcome('unsubscribed')).toBe('new');
    expect(subscribeOutcome('pending_confirmation')).toBe('renew_pending');
    expect(subscribeOutcome('confirmed')).toBe('already');
    expect(subscribeOutcome('suppressed')).toBe('already');
  });
});
