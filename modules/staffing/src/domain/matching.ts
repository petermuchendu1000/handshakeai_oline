/**
 * The matching evaluator (14 §4.5): one pure function set used for the A-08 candidate table, the E-16 card
 * reasons, the E-17 "why you got this offer" and the E-19 "why not yet" explanation. No I/O, no clock, no
 * randomness: every input is a snapshot, so a run replays identically (I-14).
 *
 * Allow-listed facts only (§4.5.5, I-13): `MatchInput` has no field for review history, declines, earnings,
 * Work log speed, referral source, name or any protected characteristic. The private minimum is read only by
 * gate G8 and country only by gate G3; neither is a sort key (F6). `ALLOWED_FEATURE_COLUMNS` lists the
 * `candidate_features` columns the evaluator may read (test `staffing.matching_uses_only_allowlisted_factors`).
 */
import { canonicalSha256, sha256Hex } from './hash';

export const GATE_CODES = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10', 'G11', 'G12', 'G13'] as const;
export type GateCode = (typeof GATE_CODES)[number];
export const TIER_CODES = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;
export type TierCode = (typeof TIER_CODES)[number];

export const LEVELS = ['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead'] as const;
export type Level = (typeof LEVELS)[number];

/** `candidate_features` columns the evaluator reads (and nothing else). */
export const ALLOWED_FEATURE_COLUMNS = [
  'practitioner_id', 'practitioner_status', 'country_code', 'fields', 'verified_credentials', 'languages',
  'work_authorisation_countries', 'level', 'qualification_bands', 'trained_standard_ids', 'calibrated_standard_ids',
  'available_weekly_seconds', 'committed_weekly_seconds', 'available_from_on', 'private_min_rate_minor',
  'private_min_currency', 'private_min_rate_unit', 'looking_for_work_paused_until', 'offer_restricted',
  'restriction_review_ref', 'protected_categories', 'protected_stepped_away_until', 'declared_conflicts',
  'mfa_enrolled', 'is_deletion_pending', 'admitted_panel_ids', 'first_admitted_at', 'last_offered_at', 'refreshed_at',
] as const;

/** Factors that may never rank or exclude anyone (§4.5.5); a policy naming one is refused. */
export const FORBIDDEN_FACTORS = [
  'private_min_rate_minor', 'country_code', 'time_zone', 'review_agreement_rate', 'approval_rate', 'rework_rate',
  'appeal_history', 'challenge_history', 'pay_query_history', 'support_tickets', 'declines', 'expiries',
  'decline_reasons', 'standing_status', 'referral_source', 'referrer_self_rating', 'work_log_speed', 'hours_worked',
  'earnings', 'name', 'photo', 'age', 'gender', 'ethnicity', 'nationality', 'ai_summary',
] as const;

export type Audience = 'practitioner' | 'staff' | 'both';
export interface MatchReason {
  readonly code: string;
  readonly params: Readonly<Record<string, string | number>>;
  readonly audience: Audience;
}
export interface GateResult {
  readonly gate: GateCode;
  readonly passed: boolean;
  readonly reasons: readonly MatchReason[];
}

export interface FieldFact { fieldId: string; subFieldIds: string[]; years: number | null; currentPractice: boolean; practiceSetting: string | null }
export interface CredentialFact { credentialTypeId: string; jurisdiction: string; verifiedOn: string | null; expiresOn: string | null }
export interface LanguageFact { language: string; proficiency: string }
export interface BandFact { qualificationId: string; band: string }
export interface ConflictFact { kind: 'lab_org' | 'sector'; ref: string }
export interface TaskFamilyFact { labOrgId: string; sector: string; taskFamily: string }
export interface Money { amountMinor: string; currency: string }

/** Requirement criteria (PanelSpecCriterion v1). Accepted sets, never guessed orderings. */
export type Criterion =
  | { kind: 'field'; fieldId: string; subFieldId?: string | undefined }
  | { kind: 'credential'; credentialTypeId: string; jurisdiction: string }
  | { kind: 'years_in_practice'; minYears: number; fieldId?: string | undefined }
  | { kind: 'current_practice' }
  | { kind: 'language'; language: string; proficiencies: string[] }
  | { kind: 'availability'; minWeeklySeconds: number }
  | { kind: 'region'; countryCodes: string[] }
  | { kind: 'qualification_band'; qualificationId: string; bands: string[] }
  | { kind: 'level'; minLevel: Level };

export interface Requirement { strength: 'must' | 'preferred'; criterion: Criterion }

export interface EngagementSnapshot {
  engagementId: string;
  labOrgId: string;
  projectId: string;
  fieldId: string;
  /** Panels whose admitted members are in the pool: the field panel, plus its parent when the engagement accepts it. */
  panelIds: string[];
  /** Must-have requirements published on the listing (13); spec must rows are a subset (I-15). */
  listingMusts: Criterion[];
  acceptedQualifications: { qualificationId: string; bands: string[]; paidEstimate: string | null }[];
  expectedWeeklySeconds: number;
  startOn: string;
  eligibleCountries: string[];
  protectedCategory: string | null;
  rate: { amountMinor: string; currency: string; unit: 'hour' | 'brief' | 'item' | 'review' | 'module' };
  /** Hourly equivalent for per-unit rates (35 R-105); null when the card gives no estimate range. */
  hourlyEquivalentMinor: string | null;
  sector: string;
  taskFamily: string | null;
  excludeConcurrentTaskFamily: boolean;
  standardVersionId: string | null;
  requiresIdentityVerification: boolean;
  requiresCalibration: boolean;
  securityTier: 'standard' | 'restricted';
}

export interface SpecSnapshot {
  panelSpecId: string | null;
  placesNeeded: number;
  rows: Requirement[];
  compositionTargets: { category: string; targetShareBps: number }[];
}

export interface MatchInput {
  practitionerId: string;
  admittedPanelIds: string[];
  fields: FieldFact[];
  verifiedCredentials: CredentialFact[];
  languages: LanguageFact[];
  level: Level;
  qualificationBands: BandFact[];
  countryCode: string | null;
  workAuthorisationCountries: string[];
  availableWeeklySeconds: number | null;
  committedWeeklySeconds: number;
  availableFromOn: string | null;
  privateMinimum: { amountMinor: string; currency: string; unit: 'hour' } | null;
  offerRestricted: boolean;
  restrictionReviewRef: string | null;
  lookingForWorkPausedUntil: string | null;
  protectedCategories: string[];
  protectedSteppedAwayUntil: string | null;
  declaredConflicts: ConflictFact[];
  liveTaskFamilies: TaskFamilyFact[];
  trainedStandardIds: string[];
  calibratedStandardIds: string[];
  identityVerified: boolean;
  mfaEnrolled: boolean;
  openOfferCount: number;
  hasOfferOrPlacementOnEngagement: boolean;
  lastOfferedAt: string | null;
  firstAdmittedAt: string | null;
  practiceSetting: string | null;
}

export interface MatchParameters {
  idlePriorityDays: number;
  maxOpenOffersPerPractitioner: number;
  overcommitFactorBps: number;
  idleFloorShareBps: number;
  minFreeCapacityFractionBps: number;
  fxToleranceBps: number;
  startDateSlackDays: number;
}

export interface Policy { versionId: string; gates: readonly GateCode[]; tiers: readonly TierCode[]; parameters: MatchParameters }

export interface RunContext {
  runId: string;
  /** Instant the run evaluates at (ISO). */
  now: string;
  /** Country → `CheckEligibility = eligible` (12), resolved once per run. */
  countryEligible: Readonly<Record<string, boolean>>;
  /** Currency → parts-per-million rate into the engagement currency (17 `GetReferenceFxRate`); missing = ambiguous. */
  fxPpm: Readonly<Record<string, number>>;
}

export interface Tiers {
  t2Band: number;
  t2Met: number;
  t2Total: number;
  t3Idle: boolean;
  t4StepsDone: number;
  t4StepsTotal: number;
  t5CapacityFit: boolean;
  t6DaysWaiting: number;
  t7Tiebreak: string;
}

// ---- helpers ---------------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;

function dayNumber(isoDateOrInstant: string): number {
  const ms = Date.parse(isoDateOrInstant.length === 10 ? `${isoDateOrInstant}T00:00:00Z` : isoDateOrInstant);
  return Math.floor(ms / DAY_MS);
}

/** Whole UTC days from `from` to `to` (never negative). */
export function wholeDaysBetween(from: string, to: string): number {
  return Math.max(0, dayNumber(to) - dayNumber(from));
}

export function addDays(isoDate: string, days: number): string {
  return new Date((dayNumber(isoDate) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** `US-*` matches `US-NY`; an exact code matches itself; `*` matches all. */
export function jurisdictionMatches(pattern: string, held: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('*')) return held.startsWith(pattern.slice(0, -1));
  return pattern === held;
}

export function freeSeconds(p: Pick<MatchInput, 'availableWeeklySeconds' | 'committedWeeklySeconds'>, overcommitFactorBps = 10_000): number {
  if (p.availableWeeklySeconds === null) return 0;
  return Math.max(0, Math.floor((p.availableWeeklySeconds * overcommitFactorBps) / 10_000) - p.committedWeeklySeconds);
}

function levelRank(level: Level): number {
  return LEVELS.indexOf(level);
}

function reason(code: string, params: Record<string, string | number> = {}, audience: Audience = 'both'): MatchReason {
  return { code, params, audience };
}

/** Whether one criterion holds, and the reason it does not. Pure; the same check for musts and preferreds. */
export function checkCriterion(c: Criterion, p: MatchInput, e: EngagementSnapshot): MatchReason | null {
  switch (c.kind) {
    case 'field': {
      const f = p.fields.find((x) => x.fieldId === c.fieldId);
      if (!f || (c.subFieldId !== undefined && !f.subFieldIds.includes(c.subFieldId))) {
        return reason('needs_field', { field: c.subFieldId ?? c.fieldId });
      }
      return null;
    }
    case 'credential': {
      const held = p.verifiedCredentials.filter((x) => x.credentialTypeId === c.credentialTypeId);
      const ok = held.some((x) => jurisdictionMatches(c.jurisdiction, x.jurisdiction) && (x.expiresOn === null || x.expiresOn >= e.startOn));
      return ok ? null : reason('needs_credential', { type: c.credentialTypeId, jurisdiction: c.jurisdiction, held: held.map((h) => h.jurisdiction).sort().join(',') });
    }
    case 'years_in_practice': {
      const years = Math.max(0, ...p.fields.filter((f) => c.fieldId === undefined || f.fieldId === c.fieldId).map((f) => f.years ?? 0));
      return years >= c.minYears ? null : reason('needs_years', { required: c.minYears, have: years });
    }
    case 'current_practice':
      return p.fields.some((f) => f.fieldId === e.fieldId && f.currentPractice) ? null : reason('needs_current_practice');
    case 'language':
      return p.languages.some((l) => l.language === c.language && c.proficiencies.includes(l.proficiency))
        ? null
        : reason('needs_language', { language: c.language, level: c.proficiencies.join(',') });
    case 'availability':
      return (p.availableWeeklySeconds ?? 0) >= c.minWeeklySeconds ? null : reason('needs_availability', { needed: c.minWeeklySeconds });
    case 'region':
      return p.countryCode !== null && c.countryCodes.includes(p.countryCode) ? null : reason('needs_region');
    case 'qualification_band':
      return p.qualificationBands.some((b) => b.qualificationId === c.qualificationId && c.bands.includes(b.band))
        ? null
        : reason('needs_qualification_band', { qualification: c.qualificationId, band: c.bands.join(',') });
    case 'level':
      return levelRank(p.level) >= levelRank(c.minLevel) ? null : reason('needs_level', { level: c.minLevel });
  }
}

function mustCriteria(e: EngagementSnapshot, s: SpecSnapshot): Criterion[] {
  const all = [...e.listingMusts, ...s.rows.filter((r) => r.strength === 'must').map((r) => r.criterion)];
  const seen = new Set<string>();
  return all.filter((c) => {
    const key = canonicalSha256(c);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Rate comparison for G8: true when the offer pays below the private minimum (ambiguity counts as below). */
export function belowPrivateMinimum(
  rate: { amountMinor: string; currency: string; unit: string },
  hourlyEquivalentMinor: string | null,
  min: MatchInput['privateMinimum'],
  fxToleranceBps: number,
  fxPpm: Readonly<Record<string, number>>,
): boolean {
  if (min === null) return false;
  const hourly = rate.unit === 'hour' ? rate.amountMinor : hourlyEquivalentMinor;
  if (hourly === null) return true;
  const offer = BigInt(hourly);
  if (min.currency === rate.currency) return offer < BigInt(min.amountMinor);
  const ppm = fxPpm[min.currency];
  if (ppm === undefined) return true;
  // Converted minimum, raised by the tolerance margin: a near miss counts as below (§4.5.3 G8).
  const converted = (BigInt(min.amountMinor) * BigInt(ppm) * BigInt(10_000 + fxToleranceBps)) / (1_000_000n * 10_000n);
  return offer < converted;
}

export function isBelowPrivateMinimum(e: EngagementSnapshot, p: MatchInput, pol: MatchParameters, ctx: RunContext): boolean {
  return belowPrivateMinimum(e.rate, e.hourlyEquivalentMinor, p.privateMinimum, pol.fxToleranceBps, ctx.fxPpm);
}

// ---- gates -----------------------------------------------------------------------------------------------------

type GateFn = (e: EngagementSnapshot, s: SpecSnapshot, p: MatchInput, pol: MatchParameters, ctx: RunContext) => MatchReason[];

const GATES: Readonly<Record<GateCode, GateFn>> = {
  G1: (e, _s, p) => (p.admittedPanelIds.some((id) => e.panelIds.includes(id)) ? [] : [reason('needs_panel_admission', { panel: e.panelIds[0] ?? '' })]),
  G2: (e, s, p) => mustCriteria(e, s).map((c) => checkCriterion(c, p, e)).filter((r): r is MatchReason => r !== null),
  G3: (e, _s, p, _pol, ctx) => {
    const out: MatchReason[] = [];
    const country = p.countryCode;
    if (country === null || !e.eligibleCountries.includes(country) || ctx.countryEligible[country] !== true) {
      out.push(reason('country_not_eligible', { country: country ?? '' }));
    }
    if (country !== null && !p.workAuthorisationCountries.includes(country)) out.push(reason('needs_work_authorisation'));
    return out;
  },
  G4: (e, _s, p) => {
    if (e.acceptedQualifications.length === 0) return [];
    const met = e.acceptedQualifications.some((q) => p.qualificationBands.some((b) => b.qualificationId === q.qualificationId && q.bands.includes(b.band)));
    const first = e.acceptedQualifications[0];
    return met || first === undefined ? [] : [reason('needs_qualification', { qualification: first.qualificationId, paid_estimate: first.paidEstimate ?? '' })];
  },
  G5: (_e, _s, p) => (p.offerRestricted ? [reason('offers_paused_restriction', { account_review_ref: p.restrictionReviewRef ?? '' })] : []),
  G6: (e, _s, p) => (p.lookingForWorkPausedUntil !== null && p.lookingForWorkPausedUntil >= e.startOn ? [reason('paused_by_you', { until: p.lookingForWorkPausedUntil })] : []),
  G7: (e, _s, p, pol) => {
    const free = freeSeconds(p, pol.overcommitFactorBps);
    const needed = Math.ceil((e.expectedWeeklySeconds * pol.minFreeCapacityFractionBps) / 10_000);
    return free >= needed ? [] : [reason('availability_short', { free, needed })];
  },
  G8: (e, _s, p, pol, ctx) =>
    isBelowPrivateMinimum(e, p, pol, ctx) ? [reason('below_private_minimum', {}, 'practitioner'), reason('below_private_minimum_flag', {}, 'staff')] : [],
  G9: (e, _s, p, _pol, ctx) => {
    if (e.protectedCategory === null) return [];
    const steppedAway = p.protectedSteppedAwayUntil !== null && p.protectedSteppedAwayUntil > ctx.now;
    return p.protectedCategories.includes(e.protectedCategory) && !steppedAway ? [] : [reason('protected_not_opted_in')];
  },
  G10: (e, _s, p, pol) =>
    p.availableFromOn !== null && p.availableFromOn > addDays(e.startOn, pol.startDateSlackDays) ? [reason('start_date_late', { available_from: p.availableFromOn })] : [],
  G11: (_e, _s, p) => (p.hasOfferOrPlacementOnEngagement ? [reason('already_on_engagement')] : []),
  G12: (_e, _s, p, pol) => (p.openOfferCount >= pol.maxOpenOffersPerPractitioner ? [reason('open_offer_limit', { limit: pol.maxOpenOffersPerPractitioner })] : []),
  G13: (e, _s, p) => {
    const out: MatchReason[] = [];
    if (p.declaredConflicts.some((c) => (c.kind === 'lab_org' && c.ref === e.labOrgId) || (c.kind === 'sector' && c.ref === e.sector))) {
      out.push(reason('conflict_declared'));
    }
    if (
      e.excludeConcurrentTaskFamily && e.taskFamily !== null &&
      p.liveTaskFamilies.some((t) => t.labOrgId !== e.labOrgId && t.sector === e.sector && t.taskFamily === e.taskFamily)
    ) {
      // Never names the other lab (§4.5.3).
      out.push(reason('concurrent_task_family'));
    }
    return out;
  },
};

/** Every gate of the policy for one candidate, no short circuit (§4.5.3). */
export function evaluateGates(e: EngagementSnapshot, s: SpecSnapshot, p: MatchInput, pol: Policy, ctx: RunContext): GateResult[] {
  return pol.gates.map((gate) => {
    const reasons = GATES[gate](e, s, p, pol.parameters, ctx);
    return { gate, passed: reasons.length === 0, reasons };
  });
}

/** Onboarding steps a candidate already satisfies for this engagement (T4, E-16 "3 of 4 steps done"). */
export function reusableSteps(e: EngagementSnapshot, p: MatchInput): { done: number; total: number } {
  const steps: boolean[] = [];
  if (e.requiresIdentityVerification) steps.push(p.identityVerified);
  if (e.standardVersionId !== null) steps.push(p.trainedStandardIds.includes(e.standardVersionId));
  if (e.requiresCalibration && e.standardVersionId !== null) steps.push(p.calibratedStandardIds.includes(e.standardVersionId));
  if (e.securityTier === 'restricted') steps.push(p.mfaEnrolled);
  return { done: steps.filter(Boolean).length, total: steps.length };
}

export function preferredBand(met: number, total: number): number {
  if (total === 0 || met === total) return 3;
  if (met * 3 >= total * 2) return 2;
  return met > 0 ? 1 : 0;
}

export function tierValues(e: EngagementSnapshot, s: SpecSnapshot, p: MatchInput, pol: Policy, ctx: RunContext): Tiers {
  const preferred = s.rows.filter((r) => r.strength === 'preferred');
  const met = preferred.filter((r) => checkCriterion(r.criterion, p, e) === null).length;
  const since = p.lastOfferedAt ?? p.firstAdmittedAt ?? ctx.now;
  const daysWaiting = wholeDaysBetween(since, ctx.now);
  const free = freeSeconds(p, pol.parameters.overcommitFactorBps);
  const steps = reusableSteps(e, p);
  return {
    t2Band: preferredBand(met, preferred.length),
    t2Met: met,
    t2Total: preferred.length,
    t3Idle: daysWaiting >= pol.parameters.idlePriorityDays && free > 0,
    t4StepsDone: steps.done,
    t4StepsTotal: steps.total,
    t5CapacityFit: free >= e.expectedWeeklySeconds,
    t6DaysWaiting: daysWaiting,
    t7Tiebreak: sha256Hex(`${ctx.runId}|${p.practitionerId}`),
  };
}

const TIER_COMPARATORS: Readonly<Record<TierCode, (a: Tiers, b: Tiers) => number>> = {
  T2: (a, b) => b.t2Band - a.t2Band,
  T3: (a, b) => Number(b.t3Idle) - Number(a.t3Idle),
  T4: (a, b) => b.t4StepsDone - a.t4StepsDone,
  T5: (a, b) => Number(b.t5CapacityFit) - Number(a.t5CapacityFit),
  T6: (a, b) => b.t6DaysWaiting - a.t6DaysWaiting,
  T7: (a, b) => (a.t7Tiebreak < b.t7Tiebreak ? -1 : a.t7Tiebreak > b.t7Tiebreak ? 1 : 0),
};

/** Lexicographic order of the policy's tiers (§4.5.4); T7 always closes the order so it is total. */
export function compareTiers(a: Tiers, b: Tiers, tiers: readonly TierCode[] = TIER_CODES): number {
  for (const t of tiers) {
    const d = TIER_COMPARATORS[t](a, b);
    if (d !== 0) return d;
  }
  return TIER_COMPARATORS.T7(a, b);
}

export interface Ranked extends Tiers {
  practitionerId: string;
  practiceSetting: string | null;
  promoted: { kind: 'composition_target'; category: string } | { kind: 'idle_floor' } | null;
}

/** placed + reserved counts per composition category before this run. */
export type MixCounts = Record<string, number>;

function mostUnderTarget(targets: SpecSnapshot['compositionTargets'], placesNeeded: number, mix: MixCounts, chosen: readonly Ranked[]): string | null {
  let best: { category: string; deficit: number } | null = null;
  for (const t of [...targets].sort((a, b) => (a.category < b.category ? -1 : 1))) {
    const want = Math.ceil((t.targetShareBps * placesNeeded) / 10_000);
    const have = (mix[t.category] ?? 0) + chosen.filter((c) => c.practiceSetting === t.category).length;
    const deficit = want - have;
    if (deficit > 0 && (best === null || deficit > best.deficit)) best = { category: t.category, deficit };
  }
  return best?.category ?? null;
}

/**
 * Selection of the first K = places open (§4.5.4): composition promotions within the same T2 band, then the idle
 * floor (F3) within one band of the candidate displaced. Ranks after K continue in plain tier order.
 */
export function selectForPlaces(sorted: readonly Ranked[], k: number, spec: SpecSnapshot, mix: MixCounts, pol: Policy): Ranked[] {
  const out: Ranked[] = [];
  const pool = sorted.map((r) => ({ ...r, promoted: null }) as Ranked);
  const idleQuota = Math.ceil((k * pol.parameters.idleFloorShareBps) / 10_000);
  while (out.length < k && pool.length > 0) {
    let pick = pool[0] as Ranked;
    const deficit = mostUnderTarget(spec.compositionTargets, spec.placesNeeded, mix, out);
    if (deficit !== null && pick.practiceSetting !== deficit) {
      const alt = pool.find((c) => c.practiceSetting === deficit && c.t2Band === pick.t2Band);
      if (alt) pick = { ...alt, promoted: { kind: 'composition_target', category: deficit } };
    }
    const idleTaken = out.filter((c) => c.t3Idle).length;
    if (pick.promoted === null && !pick.t3Idle && k - out.length <= idleQuota - idleTaken) {
      const floor = pick.t2Band - 1;
      const alt = pool.find((c) => c.t3Idle && c.t2Band >= floor);
      if (alt) pick = { ...alt, promoted: { kind: 'idle_floor' } };
    }
    out.push(pick);
    pool.splice(pool.findIndex((c) => c.practitionerId === pick.practitionerId), 1);
  }
  return [...out, ...pool];
}

/** Rendered reasons of an eligible candidate (E-17 "why you got this offer", A-08 reason text). */
export function eligibleReasons(t: Tiers, ranked: Ranked | undefined, mustCount: number): MatchReason[] {
  const out: MatchReason[] = [reason('meets_must_requirements', { count: mustCount })];
  if (t.t2Total > 0) out.push(reason('preferred_met', { met: t.t2Met, total: t.t2Total }));
  if (t.t3Idle) out.push(reason('idle_priority', { days_waiting: t.t6DaysWaiting }));
  out.push(reason('days_waiting', { days: t.t6DaysWaiting }));
  if (t.t4StepsTotal > 0) out.push(reason('steps_done', { done: t.t4StepsDone, total: t.t4StepsTotal }));
  if (t.t5CapacityFit) out.push(reason('capacity_fit'));
  if (ranked?.promoted?.kind === 'composition_target') out.push(reason('composition_target', { category: ranked.promoted.category }));
  if (ranked?.promoted?.kind === 'idle_floor') out.push(reason('idle_floor', { days_waiting: t.t6DaysWaiting }));
  return out;
}

export interface CandidateResult {
  practitionerId: string;
  eligible: boolean;
  gateResults: GateResult[];
  tiers: Tiers;
  rankPosition: number | null;
  promoted: Ranked['promoted'];
  reasons: MatchReason[];
}

export interface RunResult {
  candidates: CandidateResult[];
  evaluatedN: number;
  eligibleN: number;
  gateFailureCounts: Record<string, number>;
  inputSha256: string;
}

export interface RunInputs {
  engagement: EngagementSnapshot;
  spec: SpecSnapshot;
  policy: Policy;
  context: RunContext;
  placesOpen: number;
  mix: MixCounts;
  candidates: MatchInput[];
}

/** Excluded silently from the pool (§4.5.3 last paragraph): closed accounts and accounts in deletion cooling-off. */
export interface PoolFact { practitionerStatus: 'active' | 'closed'; isDeletionPending: boolean }
export function inPool(f: PoolFact): boolean {
  return f.practitionerStatus === 'active' && !f.isDeletionPending;
}

/** The whole run (§4.5.2): gates for everyone, tiers for the eligible, order, selection, reasons, hash. */
export function runMatching(inputs: RunInputs): RunResult {
  const { engagement: e, spec: s, policy: pol, context: ctx } = inputs;
  const ordered = [...inputs.candidates].sort((a, b) => (a.practitionerId < b.practitionerId ? -1 : 1));
  const evaluated = ordered.map((p) => {
    const gates = evaluateGates(e, s, p, pol, ctx);
    return { p, gates, eligible: gates.every((g) => g.passed), tiers: tierValues(e, s, p, pol, ctx) };
  });
  const gateFailureCounts: Record<string, number> = {};
  for (const c of evaluated) for (const g of c.gates) if (!g.passed) gateFailureCounts[g.gate] = (gateFailureCounts[g.gate] ?? 0) + 1;
  const eligibleSorted: Ranked[] = evaluated
    .filter((c) => c.eligible)
    .sort((a, b) => compareTiers(a.tiers, b.tiers, pol.tiers))
    .map((c) => ({ ...c.tiers, practitionerId: c.p.practitionerId, practiceSetting: c.p.practiceSetting, promoted: null }));
  const selected = selectForPlaces(eligibleSorted, inputs.placesOpen, s, { ...inputs.mix }, pol);
  const rankOf = new Map(selected.map((r, i) => [r.practitionerId, { rank: i + 1, ranked: r }]));
  const mustCount = mustCriteria(e, s).length;
  const candidates: CandidateResult[] = evaluated.map((c) => {
    const r = rankOf.get(c.p.practitionerId);
    return {
      practitionerId: c.p.practitionerId,
      eligible: c.eligible,
      gateResults: c.gates,
      tiers: c.tiers,
      rankPosition: c.eligible ? (r?.rank ?? null) : null,
      promoted: r?.ranked.promoted ?? null,
      reasons: c.eligible ? eligibleReasons(c.tiers, r?.ranked, mustCount) : c.gates.flatMap((g) => g.reasons),
    };
  });
  return {
    candidates,
    evaluatedN: candidates.length,
    eligibleN: eligibleSorted.length,
    gateFailureCounts,
    inputSha256: canonicalSha256({ engagement: e, spec: s, policy: pol, context: ctx, placesOpen: inputs.placesOpen, mix: inputs.mix, candidates: ordered }),
  };
}

/** I-15: every spec must row is published on the listing; returns the rows that are not. */
export function mustRowsNotOnListing(e: EngagementSnapshot, spec: SpecSnapshot): Criterion[] {
  const listing = new Set(e.listingMusts.map((c) => canonicalSha256(c)));
  return spec.rows.filter((r) => r.strength === 'must' && r.criterion.kind !== 'field' && !listing.has(canonicalSha256(r.criterion))).map((r) => r.criterion);
}

/** E-16 board class (§4.5.9): 0 all steps done, 1 eligible with steps, 2 actionable unmet, 3 not open to them. */
export function boardClass(gates: readonly GateResult[], steps: { done: number; total: number }): 0 | 1 | 2 | 3 {
  const failed = gates.filter((g) => !g.passed).map((g) => g.gate);
  if (failed.length === 0) return steps.done === steps.total ? 0 : 1;
  const notOpen: GateCode[] = ['G3', 'G9', 'G13', 'G5'];
  return failed.some((g) => notOpen.includes(g)) ? 3 : 2;
}

/** Policy validation for PublishMatchingPolicy (I-13): only G1–G13 and T2–T7, each once, no forbidden factor. */
export function validatePolicyShape(gates: readonly string[], tiers: readonly string[], parameterKeys: readonly string[]): string | null {
  const g = new Set<string>(GATE_CODES);
  const t = new Set<string>(TIER_CODES);
  if (gates.some((x) => !g.has(x)) || new Set(gates).size !== gates.length) return 'gates';
  if (tiers.some((x) => !t.has(x)) || new Set(tiers).size !== tiers.length) return 'tiers';
  const forbidden = new Set<string>(FORBIDDEN_FACTORS);
  if (parameterKeys.some((k) => forbidden.has(k))) return 'parameters';
  return null;
}
