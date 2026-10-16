import { describe, expect, test } from 'vitest';
import { canTransitionApplication, isApplicantWorkDone, mergeChecklist, nextOpenStep, planChecklist, progress, violatesC1, type RequirementRow } from '../../src/domain/application';
import { capacityAllowsAdmit, checkApprover, checkDecide, reasonCodeAllowed, requiresSecondReview, reviewRouteFor, sentenceCount, type DecideGuardInput } from '../../src/domain/decision';
import { checkEligibilityInput, resolveEligibility, type EligibilityRow } from '../../src/domain/eligibility';
import { filterClaims } from '../../src/domain/ai-assist';
import { checkIssue, checkPublish, checkStartAttempt, lowerMedian, meetsBand, proposeBand, resultDates, validateBandScheme } from '../../src/domain/qualification';
import { canTransitionScreening, formatAvailable } from '../../src/domain/screening';
import type { Band, StepTemplates } from '../../src/domain/schemas';

const templates: StepTemplates = {
  profile: { group_key: 'profile', position: 0, estimate_min_seconds: 240, estimate_max_seconds: 240, is_paid: false },
  credentials: { group_key: 'profile', position: 1, estimate_min_seconds: 300, estimate_max_seconds: 300, is_paid: false },
  availability: { group_key: 'profile', position: 2, estimate_min_seconds: 120, estimate_max_seconds: 120, is_paid: false },
  identity: { group_key: 'verification', position: 0, estimate_min_seconds: 180, estimate_max_seconds: 180, is_paid: false },
  phone: { group_key: 'verification', position: 2, estimate_min_seconds: 60, estimate_max_seconds: 60, is_paid: false },
  qualification: { group_key: 'qualification', position: 0, estimate_min_seconds: 1200, estimate_max_seconds: 1200, is_paid: true },
  decision: { group_key: 'decision', position: 0, estimate_min_seconds: 1, estimate_max_seconds: 1, is_paid: false },
};
const req = (kind: RequirementRow['kind'], requirement: RequirementRow['requirement'] = 'required', extra: Partial<RequirementRow> = {}): RequirementRow => ({ kind, requirement, subjectType: null, subjectId: null, ...extra });
const bands: Band[] = [
  { code: 'below', label: 'Below standard', rank: 1, practitioner_label: 'Below standard' },
  { code: 'approaching', label: 'Approaching', rank: 2, practitioner_label: 'Approaching' },
  { code: 'meets', label: 'Meets', rank: 3, practitioner_label: 'Meets' },
  { code: 'exceeds', label: 'Exceeds', rank: 4, practitioner_label: 'Exceeds' },
];

describe('application state machine (12 §3.1)', () => {
  test('documented transitions only', () => {
    expect(canTransitionApplication('in_progress', 'under_review')).toBe(true);
    expect(canTransitionApplication('under_review', 'information_requested')).toBe(true);
    expect(canTransitionApplication('information_requested', 'decided')).toBe(true);
    expect(canTransitionApplication('decided', 'in_progress')).toBe(false);
    expect(canTransitionApplication('withdrawn', 'under_review')).toBe(false);
  });
});

describe('vetting.c1_required_steps_over_threshold_paid (app side): checklist builder fails closed', () => {
  test('an unpaid required step over the threshold is refused; optional steps are exempt', () => {
    expect(violatesC1({ requirement: 'required', isPaid: false, estimateMaxSeconds: 240 }, 120)).toBe(true);
    expect(violatesC1({ requirement: 'optional', isPaid: false, estimateMaxSeconds: 9999 }, 120)).toBe(false);
    expect(violatesC1({ requirement: 'client_required', isPaid: true, estimateMaxSeconds: 9999 }, 120)).toBe(false);
    const plan = planChecklist({ requirements: [req('profile'), req('phone', 'optional')], templates, thresholdSeconds: 120, facts: new Map() });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.violations.map((v) => v.kind)).toEqual(['profile']);
  });
  test('with the threshold at five minutes the same checklist plans, each row stores the threshold', () => {
    const plan = planChecklist({ requirements: [req('profile'), req('credentials'), req('identity'), req('phone', 'optional')], templates, thresholdSeconds: 300, facts: new Map() });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.steps.every((s) => s.c1ThresholdSeconds === 300)).toBe(true);
      expect(plan.steps.at(-1)?.kind).toBe('decision');
    }
  });
  test('a missing step template fails closed', () => {
    const plan = planChecklist({ requirements: [req('background_check', 'client_required')], templates, thresholdSeconds: 300, facts: new Map() });
    expect(plan.ok).toBe(false);
  });
});

describe('checklist planning, reuse and completion (12 §3.2, §4.2)', () => {
  const qualId = '0192f2a0-0000-7000-8000-00000000aaaa';
  const rows = [req('profile'), req('credentials'), req('availability'), req('identity'), req('qualification', 'required', { subjectType: 'qualification', subjectId: qualId, estimateMinSeconds: 2400, estimateMaxSeconds: 3000, isPaid: true, payRate: { minor: 9000n, currency: 'USD', unit: 'hour' } })];
  test('qualification is locked until the profile group is done; reused facts carry the reuse date', () => {
    const facts = new Map([['profile', { status: 'done' as const, doneAt: '2026-09-12T10:00:00.000Z', reused: true }]]);
    const plan = planChecklist({ requirements: rows, templates, thresholdSeconds: 300, facts });
    if (!plan.ok) throw new Error('plan');
    const q = plan.steps.find((s) => s.kind === 'qualification');
    expect(q?.status).toBe('locked');
    expect(q?.estimateMaxSeconds).toBe(3000);
    expect(q?.payRate?.minor).toBe(9000n);
    expect(plan.steps.find((s) => s.kind === 'profile')?.reusedDoneAt).toBe('2026-09-12T10:00:00.000Z');
  });
  test('unverifiable credential completes the step with a blocked marker (a person decides, never auto-declined)', () => {
    const facts = new Map([['credentials', { status: 'unverifiable' as const, doneAt: null }]]);
    const plan = planChecklist({ requirements: [req('credentials')], templates, thresholdSeconds: 300, facts });
    if (!plan.ok) throw new Error('plan');
    expect(plan.steps[0]?.status).toBe('done');
    expect(plan.steps[0]?.blocks).toBe('credential_unverifiable');
  });
  test('complete when every required step is done; the decision row waits on us', () => {
    const done = { status: 'done' as const, doneAt: '2026-10-01T00:00:00.000Z' };
    const facts = new Map<string, typeof done>([['profile', done], ['credentials', done], ['availability', done], ['identity', done], [`qualification:${qualId}`, done]]);
    const plan = planChecklist({ requirements: rows, templates, thresholdSeconds: 300, facts });
    if (!plan.ok) throw new Error('plan');
    expect(isApplicantWorkDone(plan.steps)).toBe(true);
    expect(plan.steps.find((s) => s.kind === 'decision')?.status).toBe('waiting_on_us');
    expect(progress(plan.steps)).toMatchObject({ done: 5, total: 5, remainingMaxSeconds: 0 });
  });
  test('merge adds steps and never removes a done step; a new required step is reported', () => {
    const plan = planChecklist({ requirements: [req('profile'), req('identity')], templates, thresholdSeconds: 300, facts: new Map() });
    if (!plan.ok) throw new Error('plan');
    const merged = mergeChecklist([{ id: 's1', kind: 'profile', subjectId: null, requirement: 'required', status: 'done', doneAt: '2026-10-01T00:00:00.000Z', reusedDoneAt: null }], plan.steps);
    expect(merged.inserts.map((s) => s.kind)).toEqual(['identity', 'decision']);
    expect(merged.updates).toHaveLength(0);
    expect(merged.newRequiredStep).toBe('identity');
    const dropped = mergeChecklist([{ id: 's9', kind: 'phone', subjectId: null, requirement: 'optional', status: 'not_started', doneAt: null, reusedDoneAt: null }], plan.steps);
    expect(dropped.notRequired).toEqual(['s9']);
  });
  test('next open step prefers required steps in display order', () => {
    const plan = planChecklist({ requirements: [req('phone', 'optional'), req('identity'), req('profile')], templates, thresholdSeconds: 300, facts: new Map() });
    if (!plan.ok) throw new Error('plan');
    expect(nextOpenStep(plan.steps)?.kind).toBe('profile');
  });
});

describe('qualification attempts and bands (12 §3.3, §4.3)', () => {
  test('vetting.one_open_attempt (app side), attempts limit, cool-off', () => {
    expect(checkStartAttempt([{ attemptNo: 1, status: 'in_progress', countsTowardLimit: true, retakeAvailableOn: null, outcome: null }], 3, '2026-10-09')).toEqual({ ok: false, refusal: { reason: 'attempt_already_open' } });
    expect(checkStartAttempt([1, 2].map((n) => ({ attemptNo: n, status: 'result_issued' as const, countsTowardLimit: true, retakeAvailableOn: null, outcome: 'not_qualified' as const })), 2, '2026-10-09')).toMatchObject({ ok: false, refusal: { reason: 'attempts_exhausted' } });
    expect(checkStartAttempt([{ attemptNo: 1, status: 'result_issued', countsTowardLimit: true, retakeAvailableOn: '2026-11-03', outcome: 'not_qualified' }], 3, '2026-10-09')).toEqual({ ok: false, refusal: { reason: 'cooloff_active', retakeOn: '2026-11-03' } });
    // Expired attempts are not counted and need no cool-off (12 §10.2).
    expect(checkStartAttempt([{ attemptNo: 1, status: 'expired', countsTowardLimit: false, retakeAvailableOn: null, outcome: null }], 1, '2026-10-09')).toEqual({ ok: true, attemptNo: 2 });
  });
  test('median per criterion rounds ties down; overall is the lowest criterion band', () => {
    expect(lowerMedian([3, 4])).toBe(3);
    const criteria = [{ key: 'accuracy', label: 'Accuracy', clause_ids: [], weight_bps: 5000 }, { key: 'reasoning', label: 'Reasoning', clause_ids: [], weight_bps: 5000 }];
    const p = proposeBand(criteria, [{ accuracy: 'exceeds', reasoning: 'meets' }, { accuracy: 'meets', reasoning: 'approaching' }], bands, 'median_per_criterion_min_overall');
    expect(p).toMatchObject({ band: 'approaching', perCriterion: { accuracy: 'meets', reasoning: 'approaching' } });
    const w = proposeBand(criteria, [{ accuracy: 'exceeds', reasoning: 'meets' }], bands, 'weighted_mean_band');
    expect(w?.band).toBe('meets');
    expect(proposeBand(criteria, [{ accuracy: 'meets' }], bands, 'median_per_criterion_min_overall')).toBeNull();
  });
  test('vetting.band_override_requires_reason (app side) and one reason per criterion', () => {
    const criteria = [{ key: 'a', label: 'A', clause_ids: [], weight_bps: 0 }, { key: 'b', label: 'B', clause_ids: [], weight_bps: 0 }];
    const given = [{ key: 'a', bandCode: 'meets', reason: 'Clear.' }, { key: 'b', bandCode: 'meets', reason: 'Sound.' }];
    expect(checkIssue(criteria, given, bands, 'exceeds', 'meets', null)).toBe('band_override_reason_required');
    expect(checkIssue(criteria, given, bands, 'exceeds', 'meets', 'A second reading of brief 2.')).toBeNull();
    expect(checkIssue(criteria, [{ key: 'a', bandCode: 'meets', reason: ' ' }, { key: 'b', bandCode: 'meets', reason: 'x' }], bands, 'meets', 'meets', null)).toBe('criterion_reason_required');
    expect(checkIssue(criteria, given.slice(0, 1), bands, 'meets', 'meets', null)).toBe('criteria_invalid');
  });
  test('threshold and dates', () => {
    expect(meetsBand(bands, 'meets', 'meets')).toBe(true);
    expect(meetsBand(bands, 'approaching', 'meets')).toBe(false);
    expect(resultDates({ today: '2026-10-09', challengeWindowDays: 7, outcome: 'not_qualified', attemptsLeft: 1, cooloffDays: 30, validForDays: null })).toEqual({ challengeDeadlineOn: '2026-10-16', retakeAvailableOn: '2026-11-08', validUntil: null });
  });
  test('vetting.c1_qualification_requires_rate_card (app side): publication guards', () => {
    const base = { format: 'written' as const, criteria: [{ key: 'a', label: 'A', clause_ids: ['0192f2a0-0000-7000-8000-000000000001'], weight_bps: 5000 }, { key: 'b', label: 'B', clause_ids: ['0192f2a0-0000-7000-8000-000000000002'], weight_bps: 5000 }], estimateMinSeconds: 600, estimateMaxSeconds: 900, rateCardValid: true, standardVersionState: 'live' as const, bandSchemePublished: true, thresholdInScheme: true, proctoring: 'none' as const, proctoringAllowed: false, publishedBy: 'p', approvedBy: 'q', aggregationMethod: 'median_per_criterion_min_overall' as const };
    expect(checkPublish(base)).toBeNull();
    expect(checkPublish({ ...base, rateCardValid: false })).toBe('rate_card_required');
    expect(checkPublish({ ...base, approvedBy: 'p' })).toBe('same_person_cannot_approve');
    expect(checkPublish({ ...base, standardVersionState: 'other' })).toBe('standard_version_not_live');
    expect(checkPublish({ ...base, proctoring: 'client_required_disclosed' })).toBe('proctoring_not_allowed');
    expect(checkPublish({ ...base, criteria: base.criteria.slice(0, 1) })).toBe('criteria_invalid');
    expect(validateBandScheme(bands)).toBeNull();
    expect(validateBandScheme([bands[0] as Band, bands[0] as Band])).toBe('codes_not_unique');
  });
});

describe('admission decisions (12 §3.4; C4, C7, C8)', () => {
  const ok: DecideGuardInput = { outcome: 'decline', reasonCode: 'APP/field_mismatch', reasoning: 'Your experience is in surgery. The panel needs internal medicine.', whatWouldChange: 'Two years of practice in internal medicine.', draftBand: 'meets', currentResultBand: 'meets', missingEvidence: [], previewGiven: 'h', previewStored: 'h', capacity: null, deciderFieldQualified: true, deciderExcluded: false, tsFlagged: false, tsCosigned: false };
  test('vetting.c8_decline_has_reason_band_and_change (app side)', () => {
    expect(checkDecide(ok)).toBeNull();
    expect(checkDecide({ ...ok, reasoning: 'Not a match.' })).toBe('reason_required');
    expect(checkDecide({ ...ok, whatWouldChange: '' })).toBe('what_would_change_required');
    expect(checkDecide({ ...ok, draftBand: 'exceeds' })).toBe('band_mismatch');
    expect(checkDecide({ ...ok, reasonCode: 'APP/panel_at_capacity' })).toBe('reason_required');
  });
  test('vetting.c8_decider_field_qualified and conflict exclusion (app side)', () => {
    expect(checkDecide({ ...ok, deciderFieldQualified: false })).toBe('decider_not_field_qualified');
    expect(checkDecide({ ...ok, deciderExcluded: true })).toBe('actor_excluded_by_conflict');
  });
  // 33 §7.2 "Carrying the ID" allows several cases to share one ID but not one case to carry several: only the
  // LEADING token of a title is read, so these two controls in one title left `vetting.c7_no_forecast_waitlist_only`
  // carried by nothing. One case per control, each title starting with its own ID.
  const admit = { ...ok, outcome: 'admit' as const, reasonCode: 'APP/meets_requirements', whatWouldChange: null };
  test('vetting.c7_admit_blocked_at_capacity (app side): zero places or a closed intake blocks the admit', () => {
    expect(checkDecide({ ...admit, capacity: { intakeStatus: 'open', placesRemaining: 0, asOf: 'x' } })).toBe('panel_at_capacity');
    expect(checkDecide({ ...admit, capacity: { intakeStatus: 'open', placesRemaining: 1, asOf: 'x' } })).toBeNull();
    expect(capacityAllowsAdmit({ intakeStatus: 'closed', placesRemaining: 10, asOf: 'x' })).toBe(false);
  });
  test('vetting.c7_no_forecast_waitlist_only (app side): no forecast at all, and a waitlist-only intake with places, both leave only the waitlist', () => {
    expect(checkDecide({ ...admit, capacity: null })).toBe('panel_at_capacity');
    expect(checkDecide({ ...admit, capacity: { intakeStatus: 'waitlist_only', placesRemaining: 5, asOf: 'x' } })).toBe('panel_at_capacity');
  });
  test('evidence pending and stale preview block the decision', () => {
    expect(checkDecide({ ...ok, missingEvidence: ['credentials'] })).toBe('evidence_pending');
    expect(checkDecide({ ...ok, previewStored: null })).toBe('preview_stale');
    expect(checkDecide({ ...ok, tsFlagged: true })).toBe('ts_cosign_required');
  });
  test('vetting.c4_decline_has_review_route (app side) and waitlists are appealable (R-165)', () => {
    expect(reviewRouteFor('decline')).toBe('appeal');
    expect(reviewRouteFor('waitlist')).toBe('appeal');
    expect(reviewRouteFor('admit')).toBe('none');
  });
  test('vetting.d47_second_reviewer_distinct (app side)', () => {
    expect(checkApprover({ preparedBy: 'u1', approverId: 'u1', tsFlagged: false, approverIsTsLead: false })).toBe('same_person_cannot_approve');
    expect(checkApprover({ preparedBy: null, approverId: 'u2', tsFlagged: false, approverIsTsLead: false })).toBe('same_person_cannot_approve');
    expect(checkApprover({ preparedBy: 'u1', approverId: 'u2', tsFlagged: true, approverIsTsLead: false })).toBe('ts_cosign_required');
    expect(checkApprover({ preparedBy: 'u1', approverId: 'u2', tsFlagged: false, approverIsTsLead: false })).toBeNull();
    expect(requiresSecondReview({ outcome: 'decline', fieldSlugs: ['cardiology', 'medicine'], secondReviewFields: ['medicine', 'law'], tsFlagged: false })).toBe(true);
    expect(requiresSecondReview({ outcome: 'decline', fieldSlugs: null, secondReviewFields: ['medicine'], tsFlagged: false })).toBe(true);
    expect(requiresSecondReview({ outcome: 'admit', fieldSlugs: ['medicine'], secondReviewFields: ['medicine'], tsFlagged: false })).toBe(false);
  });
  test('reason codes by outcome; sentences', () => {
    expect(reasonCodeAllowed('waitlist', 'APP/panel_at_capacity')).toBe(true);
    expect(reasonCodeAllowed('decline', 'APP/panel_at_capacity')).toBe(false);
    expect(reasonCodeAllowed('admit', 'APP/meets_requirements')).toBe(true);
    expect(reasonCodeAllowed('decline', 'RESTRICT/harassment')).toBe(false);
    expect(sentenceCount('One. Two! Three?')).toBe(3);
    expect(sentenceCount('No full stop')).toBe(0);
  });
});

describe('eligibility from data (12 §4.9)', () => {
  const rows: EligibilityRow[] = [
    { countryCode: 'GB', regionCode: null, versionNo: 1, eligibility: 'eligible', reasonCategory: null, expectedOn: null, waitlistAllowed: true, publicNoteKey: null },
    { countryCode: 'UA', regionCode: null, versionNo: 2, eligibility: 'not_yet', reasonCategory: 'no_payout_rail', expectedOn: '2027-04-01', waitlistAllowed: true, publicNoteKey: null },
    { countryCode: 'UA', regionCode: 'UA-43', versionNo: 1, eligibility: 'not_possible', reasonCategory: 'sanctions', expectedOn: null, waitlistAllowed: false, publicNoteKey: null },
  ];
  test('sub-national rows override the country; unlisted countries are "not yet", never eligible', () => {
    expect(resolveEligibility(rows, 'GB', null).eligibility).toBe('eligible');
    expect(resolveEligibility(rows, 'UA', 'UA-43')).toMatchObject({ eligibility: 'not_possible', waitlistAllowed: false, reasonCategory: 'sanctions' });
    expect(resolveEligibility(rows, 'UA', 'UA-30')).toMatchObject({ eligibility: 'not_yet', expectedOn: '2027-04-01' });
    expect(resolveEligibility(rows, 'FR', null)).toMatchObject({ listed: false, eligibility: 'not_yet', reasonCategory: null });
  });
  test('SetJurisdictionEligibility input rules', () => {
    expect(checkEligibilityInput({ eligibility: 'not_yet', reasonCategory: null, waitlistAllowed: true, countryCode: 'FR', regionCode: null })).toBe('reason_required');
    expect(checkEligibilityInput({ eligibility: 'not_possible', reasonCategory: 'sanctions', waitlistAllowed: true, countryCode: 'RU', regionCode: null })).toBe('invalid');
    expect(checkEligibilityInput({ eligibility: 'eligible', reasonCategory: null, waitlistAllowed: true, countryCode: 'GB', regionCode: 'FR-75' })).toBe('invalid');
  });
});

describe('vetting.c8_ai_summary_cannot_decide (app side): unsourced claims are dropped', () => {
  test('claims keep only refs that exist in the bundle', () => {
    const bundle = { applicationRef: 'AP-ABCDEF', fieldLabel: null, items: [{ type: 'credential' as const, id: 'c1', facts: { status: 'verified' } }] };
    expect(filterClaims([{ text: 'Licence verified.', evidence_refs: [{ type: 'credential', id: 'c1' }] }, { text: 'Seems great.', evidence_refs: [] }, { text: 'Ghost.', evidence_refs: [{ type: 'credential', id: 'zz' }] }], bundle)).toEqual([{ text: 'Licence verified.', evidence_refs: [{ type: 'credential', id: 'c1' }] }]);
    expect(filterClaims('not json', bundle)).toBeNull();
  });
});

describe('screening (12 §3.6)', () => {
  test('written always; AI-assisted behind its flag; live person needs scheduling', () => {
    expect(formatAvailable('written', { aiScreening: false, schedulingConfigured: false })).toBe(true);
    expect(formatAvailable('ai_assisted', { aiScreening: false, schedulingConfigured: true })).toBe(false);
    expect(formatAvailable('live_person', { aiScreening: true, schedulingConfigured: false })).toBe(false);
    expect(canTransitionScreening('interrupted', 'in_progress')).toBe(true);
    expect(canTransitionScreening('completed', 'in_progress')).toBe(false);
  });
});
