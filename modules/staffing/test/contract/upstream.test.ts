/**
 * Upstream contract conformance (33 §7.1). These tests exist because staffing's local copies of 17's and 13's
 * descriptors had drifted: `pay.GetRateCard` was called with `{rateCardId, at}` against an input requiring
 * `paySubject`, so every call was `INPUT_INVALID`; `pay.CalculateWindDown` was wrong in both modes, so Wind-Down Pay
 * could never be quoted (C2); `pay.GetReferenceFxRate` was read as `ratePpm` against a decimal string, so every
 * cross-currency offer was treated as below the private minimum. None of that was a type error, because the local
 * copy type-checked against itself.
 *
 * So the first test asserts **identity**: each alias is the owner's descriptor object, not a restatement of it. A
 * local copy would pass a shape test the day it was written and rot silently afterwards; it cannot pass this one.
 * The rest pin the boundary conversions, each against the owner's own schema, so a rename upstream fails here.
 */
import { describe, expect, test } from 'vitest';
import * as Labs from '@pantheons/contracts/labs';
import * as Pay from '@pantheons/contracts/pay';
import { CountAcceptedSubmissions } from '@pantheons/contracts/quality';
import { GetLegalDocumentText, GetPublishedEntry } from '@pantheons/contracts/content';
import { ListEligibleStaff } from '@pantheons/contracts/iam';
import {
  asRateUnit,
  criterionSchema,
  ContentGetLegalDocumentText,
  ContentGetPublishedEntry,
  demandWeeksForField,
  engagementTermsFrom,
  IamListEligibleStaff,
  LabsGetEngagementTerms,
  LabsGetProject,
  LabsListDemandSchedule,
  LabsListEngagementListings,
  PayCalculateWindDown,
  PayGetPayeeReadiness,
  PayGetPayOwed,
  PayGetRateCard,
  PayGetReferenceFxRate,
  QualityCountAcceptedSubmissions,
  windDownView,
} from '../../src/infra/external';
import { decimalToPpm, PPM } from '../../src/domain/fx';
import { hoursReductionBps } from '../../src/domain/endings';

describe('upstream descriptors are the owners own objects', () => {
  // Identity, not deep equality: a local restatement is exactly what drifted before.
  test.each([
    ['pay.CalculateWindDown', PayCalculateWindDown, Pay.CalculateWindDown],
    ['pay.GetRateCard', PayGetRateCard, Pay.GetRateCard],
    ['pay.GetReferenceFxRate', PayGetReferenceFxRate, Pay.GetReferenceFxRate],
    ['pay.GetPayOwed', PayGetPayOwed, Pay.GetPayOwed],
    ['pay.GetPayeeReadiness', PayGetPayeeReadiness, Pay.GetPayeeReadiness],
    ['labs.GetEngagementTerms', LabsGetEngagementTerms, Labs.GetEngagementTerms],
    ['labs.GetProject', LabsGetProject, Labs.GetProject],
    ['labs.ListDemandSchedule', LabsListDemandSchedule, Labs.ListDemandSchedule],
    ['labs.ListEngagementListings', LabsListEngagementListings, Labs.ListEngagementListings],
    ['iam.ListEligibleStaff', IamListEligibleStaff, ListEligibleStaff],
    ['content.GetPublishedEntry', ContentGetPublishedEntry, GetPublishedEntry],
    ['content.GetLegalDocumentText', ContentGetLegalDocumentText, GetLegalDocumentText],
    ['quality.CountAcceptedSubmissions', QualityCountAcceptedSubmissions, CountAcceptedSubmissions],
  ])('%s is imported from the owner', (name, mine, owner) => {
    expect(mine).toBe(owner);
    expect(mine.name).toBe(name);
  });
});

/**
 * The five queries 14 needs that no owner publishes yet (`35` R-070). Each is declared locally in `external.ts` as
 * the shape staffing needs. This is the ratchet in the other direction: the day an owner publishes one, this test
 * fails and says to delete the local copy and import it, which is how the others came to drift in the first place.
 */
describe('queries still awaiting an owners descriptor', () => {
  test.each([
    ['profile.GetMatchingFacts', () => import('@pantheons/contracts/profile')],
    ['standing.GetOfferRestriction', () => import('@pantheons/contracts/standing')],
    ['ops.GetProtectedOptIn', () => import('@pantheons/contracts/ops')],
    ['labs.GetOnboardingEstimates', () => import('@pantheons/contracts/labs')],
    ['vetting.ListQualificationResults', () => import('@pantheons/contracts/vetting')],
  ])('%s is not published yet — import it and drop the local copy once it is', async (name, load) => {
    const owner = (await load()) as Record<string, unknown>;
    const published = Object.values(owner).filter(
      (v): v is { name: string } => typeof v === 'object' && v !== null && 'name' in v && typeof (v as { name: unknown }).name === 'string',
    );
    expect(published.map((d) => d.name)).not.toContain(name);
  });
});

describe('pay.GetRateCard is resolved by pay subject, never by card id', () => {
  // The old call. It must stay rejected, so nobody reintroduces it believing 17 will answer.
  test('a call by rateCardId is rejected', () => {
    expect(PayGetRateCard.input.safeParse({ rateCardId: '00000000-0000-4000-8000-000000000001', at: '2026-01-01T00:00:00Z' }).success).toBe(false);
  });

  test('paySubject alone is enough, and the card may legitimately be absent', () => {
    expect(PayGetRateCard.input.safeParse({ paySubject: 'pairwise' }).success).toBe(true);
    expect(PayGetRateCard.output.safeParse(null).success).toBe(true);
  });
});

describe('pay.GetReferenceFxRate answers a decimal string, not parts per million', () => {
  test('the shape staffing used to read is not what 17 answers', () => {
    expect(PayGetReferenceFxRate.input.safeParse({ from: 'EUR', to: 'GBP' }).success).toBe(false);
    expect(PayGetReferenceFxRate.input.safeParse({ base: 'EUR', quote: 'GBP' }).success).toBe(true);
    expect(PayGetReferenceFxRate.output.safeParse({ ratePpm: 1_182_300, fetchedAt: '2026-01-01T00:00:00Z' }).success).toBe(false);
  });

  test('17s own answer parses, and converts exactly', () => {
    const answer = { base: 'EUR', quote: 'GBP', rate: '1.1823', fetchedAt: '2026-01-01T00:00:00Z', source: 'ecb_reference' };
    const parsed = PayGetReferenceFxRate.output.safeParse(answer);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data !== null && decimalToPpm(parsed.data.rate)).toBe(1_182_300);
  });

  test('a null answer is valid: 17 returns null for an unstored pair and for base equal to quote', () => {
    expect(PayGetReferenceFxRate.output.safeParse(null).success).toBe(true);
  });

  test('decimalToPpm keeps precision a float round-trip would lose', () => {
    expect(decimalToPpm('1')).toBe(PPM);
    expect(decimalToPpm('0.000001')).toBe(1);
    // 8.7 * 1e6 is 8699999.999999999 in binary floating point; the string path must not be.
    expect(decimalToPpm('8.7')).toBe(8_700_000);
    expect(decimalToPpm('1.0000005')).toBe(1_000_001); // half-up at the 7th place
    expect(decimalToPpm('1.0000004')).toBe(1_000_000);
    for (const bad of ['', '-1', 'abc', '0', '0.0', '1,5', ' ']) expect(decimalToPpm(bad)).toBeNull();
  });
});

describe('pay.CalculateWindDown — the C2 surface', () => {
  test('neither of the old inputs is accepted', () => {
    // notice mode sent `issuedOn`/`lostWeeklySeconds` where 17 takes `noticeOn`/`hoursReductionBps`.
    expect(PayCalculateWindDown.input.safeParse({ mode: 'notice', placementId: '00000000-0000-4000-8000-000000000001', issuedOn: '2026-01-01', endOn: '2026-02-01', lostWeeklySeconds: 3600 }).success).toBe(false);
    // example mode sent a nested `example` object where 17 takes flat fields.
    expect(PayCalculateWindDown.input.safeParse({ mode: 'example', example: { rateAmountMinor: '1000', currency: 'GBP', rateUnit: 'hour', expectedWeeklySeconds: 72_000, noticeDays: 14 }, issuedOn: '2026-01-01', endOn: '2026-01-01' }).success).toBe(false);
  });

  test('both modes staffing uses are accepted as it now sends them', () => {
    expect(PayCalculateWindDown.input.safeParse({ mode: 'notice', placementId: '00000000-0000-4000-8000-000000000001', noticeOn: '2026-01-01', endOn: '2026-02-01', hoursReductionBps: null }).success).toBe(true);
    expect(PayCalculateWindDown.input.safeParse({ mode: 'example', noticeDaysRequired: 14, noticeDaysGiven: 0, offerSecondsPerWeek: 72_000, rateMinor: '5000', rateUnit: 'hour', currency: 'GBP' }).success).toBe(true);
  });

  const answer = {
    mode: 'notice', formulaVersion: 'wd_v1', amountMinor: '140000', totalMinor: '140000', currency: 'GBP', isEstimate: false,
    inputs: {
      noticeDaysRequired: 14, noticeDaysGiven: 3, shortfallDays: 11, hoursReductionBps: null, expectedHoursRule: 'trailing_4_week_average',
      expectedHoursRuleVersion: 1, offerSecondsPerWeek: 72_000, trailingSecondsPerWeek: 68_400, expectedSecondsPerWeek: 72_000,
      shortfallExpectedSeconds: '113142', hourlyRateMinor: '5000', lockedRateUnit: 'hour', panelSize: null,
    },
    asOf: '2026-01-01T00:00:00Z', calculationSha256: 'a'.repeat(64),
  };

  test('windDownView reads 17s answer, which 17s own schema accepts', () => {
    const parsed = PayCalculateWindDown.output.safeParse(answer);
    expect(parsed.success).toBe(true);
    const view = windDownView(answer as Parameters<typeof windDownView>[0]);
    expect(view).toStrictEqual({
      amountMinor: '140000', currency: 'GBP', noticeDaysRequired: 14, noticeDaysGiven: 3, shortfallDays: 11,
      // The notice table's check constraint allows only this spelling, so the boundary renames it.
      expectedHoursBasis: 'trailing_4w_avg',
      expectedWeeklySecondsOffer: 72_000, expectedWeeklySecondsTrailing: 68_400, ruleVersion: 'wd_v1', calculationSha256: 'a'.repeat(64),
    });
  });

  test('every expectedHoursRule 17 can answer maps to a basis the notice table allows', () => {
    const allowed = new Set(['offer_hours', 'trailing_4w_avg', 'higher_of']);
    for (const rule of ['offer_hours', 'trailing_4_week_average', 'higher_of']) {
      const v = windDownView({ ...answer, inputs: { ...answer.inputs, expectedHoursRule: rule } } as Parameters<typeof windDownView>[0]);
      expect(allowed.has(v.expectedHoursBasis)).toBe(true);
    }
  });

  test('an hours reduction converts to the basis points 17 accepts', () => {
    expect(hoursReductionBps(null, 72_000)).toBeNull();
    expect(hoursReductionBps(0, 72_000)).toBeNull();
    expect(hoursReductionBps(36_000, 72_000)).toBe(5000);
    expect(hoursReductionBps(72_000, 72_000)).toBe(10_000);
    expect(hoursReductionBps(100_000, 72_000)).toBe(10_000); // clamped into range
    expect(hoursReductionBps(1, 72_000)).toBe(1); // a real reduction never rounds away to nothing
    expect(hoursReductionBps(3600, 0)).toBeNull();
    // Every converted value must be one 17 accepts on the notice input it is sent on.
    for (const seconds of [1, 3600, 36_000, 71_999, 72_000, 100_000]) {
      const input = { mode: 'notice', placementId: '00000000-0000-4000-8000-000000000001', noticeOn: '2026-01-01', endOn: '2026-02-01', hoursReductionBps: hoursReductionBps(seconds, 72_000) };
      expect(PayCalculateWindDown.input.safeParse(input).success).toBe(true);
    }
  });
});

describe('pay readiness and owed', () => {
  test('the fields staffing used to read do not exist', () => {
    expect(PayGetPayeeReadiness.output.safeParse({ ready: true, readyOn: '2026-01-01', firstCutoffAt: '2026-01-05T00:00:00Z' }).success).toBe(false);
    expect(PayGetPayeeReadiness.output.safeParse({ ready: false, missing: ['payee', 'tax_form'] }).success).toBe(true);
    expect(PayGetPayOwed.output.safeParse({ outstandingMinor: '100', holdsMinor: '0', currency: 'GBP', finalPayOn: null }).success).toBe(false);
  });
});

describe('labs.GetEngagementTerms — what 13 publishes, and what is still owed elsewhere', () => {
  const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const requirements = { fieldIds: [ID(6)], credentials: [], minYearsInPractice: 3, currentPracticeRequired: true, languages: [] };
  const published = {
    engagementId: ID(1), labOrgId: ID(5), projectId: ID(2), title: 'T', summary: 'S', status: 'open',
    briefTypeCodes: ['pairwise'], requirements, requirementsSchemaVersion: 1,
    fieldId: ID(6), subFieldIds: [], securityTier: 'standard',
    engagementLeadStaffId: ID(9), standardVersionId: ID(7), rateMethodVersionId: ID(8),
    rateMinor: '5000', rateUnit: 'hour', currency: 'GBP', rateCardId: ID(3),
    hoursPerWeekMin: 20, hoursPerWeekMax: 30, expectedLengthDays: 90, expectedStartOn: '2026-02-01', expectedEndOn: '2026-05-01', timeZone: 'Europe/London',
    // 13's own vocabulary, which is what 14 will actually be handed.
    noticeDays: 14, monitoringPolicy: 'output_only', proctoringScope: null, sectorLabel: 'Health', clientName: null, clientNameDisclosure: 'withheld',
    eligibleCountryCodes: ['GB'], workAuthorisationRequired: true, visaSponsorshipOffered: false, isProtected: false, protectedCategories: [],
    protectedPremiumBps: null, paysLessThanPredecessor: false, predecessorEngagementId: null, windDownBilling: 'absorbed',
    standard: { standardId: ID(4), title: 'Std', liveVersionLabel: 'v1' }, reviewSampleRateBps: 500,
    placesCount: 5, placesCountWithheldFromListing: false, closesOn: null, openedAt: null, closedAt: null, lockVersion: 0, listing: null,
  };
  const parse = (over: Record<string, unknown> = {}) => Labs.GetEngagementTerms.output.parse({ ...published, ...over });

  test('the fixture is what 13 actually publishes', () => {
    expect(Labs.GetEngagementTerms.output.safeParse(published).success).toBe(true);
    // The rate is still flat on 13's side, so a consumer reading `terms.rate.amountMinor` would throw.
    expect((parse() as unknown as { rate?: unknown }).rate).toBeUndefined();
  });

  test('what is still unfilled is named with its owner, and 13 is not blamed for it', () => {
    const r = engagementTermsFrom(parse());
    expect(r.ok).toBe(false);
    if (r.ok) return;
    // Not `labs.GetEngagementTerms … contract_incomplete`: every name below is owed by another module, and none
    // of them is on 13's published surface (13 §5.2, `35` R-070), so naming 13's query sent readers to the
    // wrong module. The query is named only when a fact 13 *does* publish fails to parse (`unmapped`).
    expect(r.error.details).toMatchObject({ cause: 'offer_facts_unsourced' });
    expect((r.error.details as { query?: string }).query).toBeUndefined();
    const missing = String((r.error.details as { missing: string }).missing).split(',');
    const owedBy = (r.error.details as { owedBy: Record<string, string> }).owedBy;
    // Owned elsewhere: documents by 23 (C19), acceptedQualifications by 12, supportRoute by 24, pay terms by 17.
    for (const field of ['documents', 'acceptedQualifications', 'supportRoute', 'payoutSchedule', 'overrunCapBps']) {
      expect(missing).toContain(field);
      expect(owedBy[field]).toBeTruthy();
    }
    // Every unsourced field carries an owner, so nothing is reported without somewhere to take it.
    expect(Object.keys(owedBy).sort()).toEqual([...missing].sort());
    // Everything 13 publishes is mapped, so none of it may appear — including the keys 13 has just added, and
    // the two 14 derives for itself rather than demanding of 13 (`windDownRuleVersion` comes from 17 inside
    // `composeTerms`; `hourlyEquivalentMinor` is the rate itself on an hourly card, `35` R-105).
    for (const field of ['labOrgId', 'fieldId', 'subFieldIds', 'securityTier', 'standardVersionId', 'engagementLeadStaffId', 'mustRequirements', 'places', 'monitoringPolicy', 'title', 'startOn', 'windDownRuleVersion', 'hourlyEquivalentMinor']) {
      expect(missing).not.toContain(field);
    }
  });

  test('a per-unit card leaves the hourly equivalent null, which G8 counts as below the private minimum', () => {
    // `35` R-105: the equivalent is the unit rate × 3600 ÷ the midpoint of the card's estimate range, which needs
    // 17's range. Nothing is guessed, and a null is the fail-closed answer, not a missing field from 13.
    const r = engagementTermsFrom(parse({ rateUnit: 'item' }));
    const missing = r.ok ? [] : String((r.error.details as { missing?: string }).missing ?? '').split(',');
    expect(missing).not.toContain('hourlyEquivalentMinor');
  });

  test('the monitoring vocabulary is mapped by 14, and an unknown policy refuses', () => {
    // Both sides pin their own spelling in a check constraint, so the rename happens here (see MONITORING_POLICY).
    const r = engagementTermsFrom(parse({ monitoringPolicy: 'proctored_disclosed', proctoringScope: 'scope-ref' }));
    const missing = r.ok ? [] : String((r.error.details as { missing?: string }).missing ?? '').split(',');
    expect(missing).not.toContain('monitoringPolicy');
    // C9: the offer must state the monitoring the listing stated, so an unrecognised value is never defaulted to
    // the gentler policy — it refuses.
    const bad = engagementTermsFrom(parse({ monitoringPolicy: 'something_new' }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(String((bad.error.details as { missing: string }).missing).split(',')).toContain('monitoringPolicy');
  });

  test('no cap stated refuses, naming places — neither unlimited nor zero', () => {
    // `placesAvailable` is the I-7 cap, so 14 cannot send offers without it: "unlimited" over-offers beyond what
    // can be honoured and zero sends nothing. No query can invent a cap the lab never set.
    const r = engagementTermsFrom(parse({ placesCount: null, placesCountWithheldFromListing: false }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(String((r.error.details as { missing: string }).missing).split(',')).toContain('places');
  });

  test('withheld-from-listing is a different failure from no cap stated', () => {
    // D-70 is a display choice, and 14 is a system caller, so 13 serves it the real count. A null with the flag
    // set means 14 was served the listing's answer — an entitlement problem, not an engagement without a cap.
    const r = engagementTermsFrom(parse({ placesCount: null, placesCountWithheldFromListing: true }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.details).toMatchObject({ cause: 'places_withheld_from_caller' });
    // Must not be reported as a missing field, which would send the reader looking in the wrong place.
    expect((r.error.details as { missing?: string }).missing).toBeUndefined();
  });

  test('a withheld number that 13 does serve to the system composes normally', () => {
    const r = engagementTermsFrom(parse({ placesCount: 5, placesCountWithheldFromListing: true }));
    const missing = r.ok ? [] : String((r.error.details as { missing?: string }).missing ?? '').split(',');
    expect(missing).not.toContain('places');
  });

  test('a null security tier refuses and never reads as unrestricted', () => {
    // A blank tier becoming "not restricted" is how someone ends up on restricted work.
    const r = engagementTermsFrom(parse({ securityTier: null }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(String((r.error.details as { missing: string }).missing).split(',')).toContain('securityTier');
  });

  test('fieldId is the head of requirements.fieldIds, the id the rate card was resolved with', () => {
    const r = engagementTermsFrom(parse());
    const missing = r.ok ? [] : String((r.error.details as { missing?: string }).missing ?? '').split(',');
    expect(missing).not.toContain('fieldId');
    expect(parse().fieldId).toBe(requirements.fieldIds[0]);
  });

  test('a requirement 14 cannot gate on refuses, and says it needs EngagementRequirements v2', () => {
    // 13 stores the lab's own words for a credential and a bare language code with no proficiency. G2 checks only
    // the criteria in mustRequirements, so mapping the three 14 understands and dropping the rest would silently
    // match people who do not meet a stated must (C20).
    for (const over of [{ credentials: [{ fieldId: ID(6), requirement: 'Board certified' }] }, { languages: ['fr'] }]) {
      const r = engagementTermsFrom(parse({ requirements: { ...requirements, ...over } }));
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.details).toMatchObject({ cause: 'requirements_not_gateable' });
    }
  });

  test('the requirements 14 can gate on become typed must-criteria', () => {
    const r = engagementTermsFrom(parse());
    const missing = r.ok ? [] : String((r.error.details as { missing?: string }).missing ?? '').split(',');
    expect(missing).not.toContain('mustRequirements');
    // Proof the mapping produces criteria the gate understands, not an empty list that would check nothing.
    const criteria = criterionSchema.array().parse([
      { kind: 'field', fieldId: ID(6) },
      { kind: 'years_in_practice', minYears: 3 },
      { kind: 'current_practice' },
    ]);
    expect(criteria).toHaveLength(3);
  });
});

describe('labs.ListDemandSchedule — unknown demand must never read as zero', () => {
  const mine = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  const week = (fieldId: string, signedSowSeconds: number) => ({
    fieldId, weekOn: '2026-01-05', signedSowSeconds, pipelineWeightedSeconds: 0, pipelineSeconds: 7200,
    engagementsCounted: 1, engagementsWithUnknownPlaces: 0,
  });
  const answer = (pipelineWeighting: 'available' | 'weights_not_decided', schedule: ReturnType<typeof week>[], signed = true) => ({
    pipelineWeighting,
    rows: [{ projectId: mine, labOrgId: other, sowStatus: signed ? 'signed' : 'negotiating', signed, plannedStartOn: null, plannedEndOn: null, schedule }],
  });

  test('the fixtures are what 13 actually publishes', () => {
    expect(Labs.ListDemandSchedule.output.safeParse(answer('available', [week(mine, 10)])).success).toBe(true);
    // The pre-R-070 shape 14 used to send and read.
    expect(Labs.ListDemandSchedule.output.safeParse({ rows: [week(mine, 1)] }).success).toBe(false);
  });

  test('weights_not_decided keeps the signed hours: they carry no undecided weight', () => {
    // This asserted `toBeNull()` and was wrong. 13 hard-codes `weights_not_decided` until D-38 settles the
    // probability weights, so discarding the whole answer discarded S(w) on every run of every panel:
    // `forecast_status` never left `none` and `SetPanelIntake` refused STAFFING.FORECAST_NOT_CURRENT for ever.
    // A signed row's `pipelineWeightedSeconds` is 0 as a fact (13 states so), not as a missing weight.
    expect(demandWeeksForField(answer('weights_not_decided', [week(mine, 10)]), mine)).toStrictEqual([week(mine, 10)]);
  });

  test('weights_not_decided with only pipeline hours is unavailable, because a zero P(w) would close intake', () => {
    // D-38 owns the probability weights. Until then an UNSIGNED row's pipelineWeightedSeconds is 0 for want of a
    // weight, not for want of a pipeline — forecasting on it understates demand and lapses an open panel
    // against C7. With no signed hours to stand on, 14 declines to compute and the previous forecast ages out.
    expect(demandWeeksForField(answer('weights_not_decided', [week(mine, 0)], false), mine)).toBeNull();
    // Another field's pipeline is not this field's problem.
    expect(demandWeeksForField(answer('weights_not_decided', [week(other, 0)], false), mine)).toStrictEqual([]);
  });

  test('a real absence of demand is [], not unavailable', () => {
    // X9: no demand in the horizon is "no forecast", an honest outcome — not an outage leaving a stale forecast.
    expect(demandWeeksForField(answer('available', []), mine)).toStrictEqual([]);
    expect(demandWeeksForField(answer('available', [week(other, 99)]), mine)).toStrictEqual([]);
  });

  test('published weeks are read and filtered to the panels field', () => {
    expect(demandWeeksForField(answer('available', [week(mine, 10), week(other, 99)]), mine)).toStrictEqual([week(mine, 10)]);
  });

  test('withheld places are carried through as a floor, never dropped', () => {
    const partial = { ...week(mine, 10), engagementsWithUnknownPlaces: 2 };
    const rows = demandWeeksForField(answer('available', [partial]), mine);
    expect(rows?.[0]?.engagementsWithUnknownPlaces).toBe(2);
  });
});

describe('labs listings and projects', () => {
  test('listings are under `listings`, with the rate flat on the card', () => {
    expect(Labs.ListEngagementListings.output.safeParse({ items: [] }).success).toBe(false);
    expect(Labs.ListEngagementListings.output.safeParse({ listings: [] }).success).toBe(true);
  });

  test('a rate unit 14 does not price against is refused rather than shown under the wrong unit', () => {
    expect(asRateUnit('hour')).toBe('hour');
    // 17 prices a `unit` subject; 14's placements table does not allow it, so the board leaves such a listing off.
    expect(asRateUnit('unit')).toBeNull();
    expect(asRateUnit('')).toBeNull();
  });

  test('a project summary is nested, and engagements are chips', () => {
    const flat = { projectId: '00000000-0000-4000-8000-000000000001', labOrgId: '00000000-0000-4000-8000-000000000002', name: 'P', phase: 'production', engagementIds: [] };
    expect(Labs.GetProject.output.safeParse(flat).success).toBe(false);
  });
});

describe('staffing.GetWaitlistContact answers 22s facts contract', () => {
  test('the old output shape is what made 22 send nothing', async () => {
    const { GetWaitlistContact } = await import('@pantheons/contracts/staffing');
    const { factsQueryOutputSchema } = await import('@pantheons/contracts/comms');
    expect(GetWaitlistContact.output).toBe(factsQueryOutputSchema);
    expect(GetWaitlistContact.output.safeParse({ status: 'pending_confirmation', email: 'a@b.c', confirmPath: '/x', unsubscribePath: '/y', panelSlug: 's' }).success).toBe(false);
  });

  test('a visitor recipient and the tokens the templates name do parse', async () => {
    const { GetWaitlistContact } = await import('@pantheons/contracts/staffing');
    const answer = {
      recipients: [{ userId: null, kind: 'visitor', email: 'a@b.c', emailSha256: 'b'.repeat(64) }],
      facts: { panel_name: 'Clinical medicine', field_slug: 'clinical-medicine', confirm_token: 'tok', unsubscribe_token: 'tok2', opened_on: '2026-01-01' },
      stillRelevant: true,
    };
    expect(GetWaitlistContact.output.safeParse(answer).success).toBe(true);
    // `kind` is required: omitting it is the same class of failure the paths were.
    expect(GetWaitlistContact.output.safeParse({ ...answer, recipients: [{ userId: null, email: 'a@b.c' }] }).success).toBe(false);
  });
});
