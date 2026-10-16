/**
 * Queries Work calls in other modules (15 §8 "sync query" rows), through the owners' published descriptors in
 * `@pantheons/contracts/<schema>`. Each adapter maps the owner's shape onto the small fact set Work needs, so the
 * commands never depend on an owner's whole view.
 *
 * Every call fails closed (AP11): an unregistered query (`<MODULE>.QUERY_NOT_REGISTERED`), an error or a fact the
 * owner does not publish means no reservation, no rate, no Protected item. Nothing is guessed.
 *
 * Mappings decided where the owners' shapes and 15 §8 differ [decided in build: reported to 12, 13, 14, 17, 18, 25]:
 * - Pinned Standard (13 has no "engagement at instant" query): the engagement's Standard (`GetEngagementTerms`) and
 *   its live version (`GetStandardVersion` by `standardId`) at reservation time.
 * - Overrun cap (17 `GetRateCard` by pay subject): `capSeconds`, else the multiple of the estimate's upper bound.
 * - Protected eligibility (25 `GetExposureAllowance`, per category): opt-in, consent to the category and the caps.
 * - Restrictions (18): a `referee` restriction does not stop authoring work; every other scope is applied.
 * - Placement (14 `GetPlacementTerms`): the tenant is not in it, so callers that need it keep the event's value.
 * - Training module (13): the engagement is not in it; the caller passes the engagement it starts from.
 * - Gold item → work item (16 `ListGoldItemWorkItems`): `quality.gold_item.retired` names the gold item and
 *   `RefreshGoldCheckPool` withdraws work items, so the mapping is asked for rather than read out of `quality.*`.
 * - Ceiling rater eligibility (16 `GetCeilingEligibility`): 16 answers per (Referee, item); 15 only chooses whom
 *   to ask, from its own placements.
 */
import type { DbTransaction, Instant, QueryCaller } from '@pantheons/kernel';
import { GetEngagementTerms, GetStandardVersion, GetTrainingModule } from '@pantheons/contracts/labs';
import { GetExposureAllowance } from '@pantheons/contracts/ops';
import { GetRateCard } from '@pantheons/contracts/pay';
import { GetCeilingEligibility, ListGoldItemWorkItems } from '@pantheons/contracts/quality';
import { GetActiveRestrictions } from '@pantheons/contracts/standing';
import { GetPlacementTerms } from '@pantheons/contracts/staffing';
import { GetQualificationRunSpec } from '@pantheons/contracts/vetting';
import type { z } from 'zod';

export type UpstreamResult<T> = { ok: true; value: T } | { ok: false; code: string };

type Descriptor = Parameters<QueryCaller>[0];

/** Calls an upstream query; any failure (including not registered) is returned as a code, never thrown. */
export async function callUpstream<D extends Descriptor>(query: QueryCaller, tx: DbTransaction, d: D, input: z.input<D['input']>): Promise<UpstreamResult<z.output<D['output']>>> {
  try {
    const r = await query(d, tx, input);
    return r.ok ? { ok: true, value: r.value } : { ok: false, code: r.error.code };
  } catch {
    return { ok: false, code: `${d.module.toUpperCase()}.DEPENDENCY_UNAVAILABLE` };
  }
}

const missing = (module: string, fact: string): { ok: false; code: string } => ({ ok: false, code: `${module.toUpperCase()}.FACT_UNAVAILABLE:${fact}` });

export type RateUnit = 'hour' | 'brief' | 'item' | 'review' | 'module';
const RATE_UNITS: readonly string[] = ['hour', 'brief', 'item', 'review', 'module'];
const isRateUnit = (u: string): u is RateUnit => RATE_UNITS.includes(u);

// ---- 13 Labs -----------------------------------------------------------------------------------------------------

export interface StandardClause {
  readonly clauseId: string;
  readonly code: string;
  readonly title: string;
  readonly body: string;
}
export interface StandardFacts {
  readonly standardVersionId: string;
  readonly versionLabel: string;
  readonly effectiveFrom: string | null;
  readonly clauses: readonly StandardClause[];
}

/** Plain text of a clause body (13 stores rich bodies as JSON; the panel shows text only). */
function bodyText(body: unknown): string {
  if (typeof body === 'string') return body;
  if (body !== null && typeof body === 'object') {
    const parts: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') parts.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if (typeof o['text'] === 'string') parts.push(o['text']);
        for (const k of ['content', 'children', 'blocks']) if (k in o) walk(o[k]);
      }
    };
    walk(body);
    return parts.join(' ').trim();
  }
  return '';
}

/** 13 `GetStandardVersion`: clause IDs of an immutable version, for validation and the Standards panel. */
export async function standardVersion(query: QueryCaller, tx: DbTransaction, input: { standardVersionId: string }): Promise<UpstreamResult<StandardFacts>> {
  const r = await callUpstream(query, tx, GetStandardVersion, { standardVersionId: input.standardVersionId, headerOnly: false });
  if (!r.ok) return r;
  if (r.value.contentDeleted) return missing('labs', 'standard_content_deleted');
  return {
    ok: true,
    value: {
      standardVersionId: r.value.standardVersionId,
      versionLabel: r.value.versionLabel,
      effectiveFrom: r.value.release?.effectiveAt ?? null,
      clauses: [...r.value.clauses].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ clauseId: c.clauseId, code: c.number, title: c.title, body: bodyText(c.body) })),
    },
  };
}

/** The Standard version new work on an engagement pins (X2): the engagement's Standard, its live version now. */
export async function pinnedStandard(query: QueryCaller, tx: DbTransaction, input: { engagementId: string; at: Instant }): Promise<UpstreamResult<{ standardVersionId: string; versionLabel: string }>> {
  const terms = await callUpstream(query, tx, GetEngagementTerms, { engagementId: input.engagementId });
  if (!terms.ok) return terms;
  const live = await callUpstream(query, tx, GetStandardVersion, { standardId: terms.value.standard.standardId, headerOnly: true });
  if (!live.ok) return live;
  const effective = live.value.release?.effectiveAt ?? null;
  if (effective !== null && effective > input.at) return missing('labs', 'standard_not_yet_effective');
  return { ok: true, value: { standardVersionId: live.value.standardVersionId, versionLabel: live.value.versionLabel } };
}

export interface EngagementFacts {
  readonly engagementId: string;
  readonly displayName: string;
  readonly clientSector: string | null;
  readonly status: string;
  readonly noticeDays: number | null;
  readonly proctoringRequired: boolean;
  readonly standardTitle: string;
  readonly standardLiveVersionLabel: string | null;
}

/** 13 `GetEngagementTerms`: facts E-23 and W-01 show beside the queue (name, sector, terms, disclosure band). */
export async function engagementTerms(query: QueryCaller, tx: DbTransaction, input: { engagementId: string }): Promise<UpstreamResult<EngagementFacts>> {
  const r = await callUpstream(query, tx, GetEngagementTerms, { engagementId: input.engagementId });
  if (!r.ok) return r;
  const t = r.value;
  return {
    ok: true,
    value: {
      engagementId: t.engagementId,
      displayName: t.title,
      clientSector: t.sectorLabel,
      status: t.status,
      noticeDays: t.noticeDays,
      proctoringRequired: t.proctoringScope !== null,
      standardTitle: t.standard.title,
      standardLiveVersionLabel: t.standard.liveVersionLabel,
    },
  };
}

export interface TrainingModuleFacts {
  readonly trainingModuleId: string;
  readonly standardVersionId: string;
  readonly status: string;
  readonly title: string;
  readonly lessons: readonly { key: string; title: string; required: boolean }[];
}

function lessonsOf(raw: unknown): { key: string; title: string; required: boolean }[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((l) => {
    if (l === null || typeof l !== 'object') return [];
    const o = l as Record<string, unknown>;
    const key = typeof o['key'] === 'string' ? o['key'] : null;
    if (key === null) return [];
    return [{ key, title: typeof o['title'] === 'string' ? o['title'] : key, required: o['required'] !== false }];
  });
}

/** 13 `GetTrainingModule` (E-21): the module's lessons and the Standard version it teaches (C3). */
export async function trainingModule(query: QueryCaller, tx: DbTransaction, input: { trainingModuleId: string }): Promise<UpstreamResult<TrainingModuleFacts>> {
  const r = await callUpstream(query, tx, GetTrainingModule, { trainingModuleId: input.trainingModuleId });
  if (!r.ok) return r;
  const m = r.value.modules.find((x) => x.trainingModuleId === input.trainingModuleId);
  if (!m) return missing('labs', 'training_module');
  return { ok: true, value: { trainingModuleId: m.trainingModuleId, standardVersionId: m.standardVersionId, status: m.status, title: m.title, lessons: lessonsOf(m.lessons) } };
}

// ---- 18 Standing -------------------------------------------------------------------------------------------------

export interface RestrictionFacts {
  readonly restrictionId: string;
  readonly scope: 'new_briefs' | 'engagement' | 'account';
  readonly engagementId: string | null;
  readonly inFlightPolicy: 'finish_and_pay' | 'return_and_pay';
}

/** 18 `GetActiveRestrictions` (35 R-096): read inside `ReserveNextBrief`, same transaction. */
export async function activeRestrictions(query: QueryCaller, tx: DbTransaction, input: { practitionerId: string }): Promise<UpstreamResult<{ restrictions: RestrictionFacts[] }>> {
  const r = await callUpstream(query, tx, GetActiveRestrictions, { practitionerId: input.practitionerId });
  if (!r.ok) return r;
  const restrictions = r.value.flatMap((x): RestrictionFacts[] =>
    x.scope === 'referee' ? [] : [{ restrictionId: x.restrictionId, scope: x.scope, engagementId: x.engagementId, inFlightPolicy: x.inFlightPolicy }],
  );
  return { ok: true, value: { restrictions } };
}

// ---- 25 Ops ------------------------------------------------------------------------------------------------------

export interface ProtectedFacts {
  readonly optedIn: boolean;
  readonly categories: readonly string[] | null;
  readonly capReached: boolean;
  readonly capResetAt: string | null;
}

/** 25 `GetExposureAllowance` for one category (X12, C14): opt-in, consent to the category, the caps. */
export async function protectedAllowance(
  query: QueryCaller,
  tx: DbTransaction,
  input: { practitionerId: string; engagementId: string; category: string; estimateMaxSeconds: number },
): Promise<UpstreamResult<ProtectedFacts>> {
  const r = await callUpstream(query, tx, GetExposureAllowance, {
    practitionerId: input.practitionerId,
    engagementId: input.engagementId,
    categoryKeys: [input.category],
    inFlightEstimateMaxSeconds: input.estimateMaxSeconds,
  });
  if (!r.ok) return r;
  const a = r.value;
  return {
    ok: true,
    value: {
      optedIn: a.reason !== 'not_opted_in',
      categories: a.reason === 'category_not_consented' ? [] : [input.category],
      capReached: a.reason === 'daily_cap' || a.reason === 'weekly_cap',
      capResetAt: `${a.resetAt}T00:00:00.000Z`,
    },
  };
}

// ---- 17 Pay ------------------------------------------------------------------------------------------------------

/** 17 pay subjects Work reserves under: brief types for production, the purpose otherwise. */
const PAY_SUBJECTS = ['pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code', 'qualification', 'training', 'calibration'] as const;
type PaySubject = (typeof PAY_SUBJECTS)[number] | 'referee_review';

/**
 * A `ceiling` brief prices under `referee_review`, not under a subject of its own. 16 §4.9.1 step 3 is one line
 * long and settles it — "Paid at the Referee rate through ordinary briefs (C1)" — and the Referee rate is 17's
 * `referee_review` card (17 §2.2: "`referee_review` is hourly ... with the C1 overrun cap per brief type"). There
 * is no `ceiling` in 17's `pay_subject` check constraint (17 §2.2) and none is needed. Without this mapping
 * `rateCard` answered `PAY.FACT_UNAVAILABLE:pay_subject:ceiling`, so `IssueCeilingBriefs` refused
 * `WORK.RATE_UNRESOLVED` for every item of every ceiling sample: the brief could not be issued, so the rating
 * could not be paid, which is the thing C1 exists to prevent.
 *
 * `realism` and `gold_check` stay null, and that is still a real answer: nothing in 15 issues a brief under either
 * purpose yet, no document names a rate for them, and 17 must not price work on a guess (AP11).
 */
export function paySubjectFor(purpose: string, briefTypeCode: string): PaySubject | null {
  if (purpose === 'ceiling') return 'referee_review';
  const subject = purpose === 'production' ? briefTypeCode : purpose;
  return (PAY_SUBJECTS as readonly string[]).includes(subject) ? (subject as PaySubject) : null;
}

/** The pay subjects a Work log session can price under: the brief subjects above plus the non-brief session kinds. */
export type SessionPaySubject = PaySubject | 'screening';

/**
 * The 17 pay subject a closed session's time prices under (`work.work_session.closed.pay_subject`). 17's accrual
 * needs it to pick a rate card, and before this field existed its subscriber skipped the event and waited for the
 * nightly re-accrual. Null is a real answer: `realism` and `gold_check` briefs are measurement work with no pay
 * subject, and 17 must not price them on a guess (AP11).
 */
export function sessionPaySubject(input: { subjectType: 'brief' | 'review' | 'training_module' | 'calibration_round' | 'screening_conversation'; purpose?: string | null; briefTypeCode?: string | null }): SessionPaySubject | null {
  switch (input.subjectType) {
    case 'review':
      return 'referee_review';
    case 'training_module':
      return 'training';
    case 'calibration_round':
      return 'calibration';
    case 'screening_conversation':
      return 'screening';
    case 'brief':
      return input.purpose && input.briefTypeCode ? paySubjectFor(input.purpose, input.briefTypeCode) : null;
  }
}

export interface RateCardFacts {
  readonly capSeconds: number;
  readonly rate: { amountMinor: string; unit: RateUnit; currency: string };
}

/** 17 `GetRateCard` (35 R-100): the overrun cap (C1) and the card rate, for an estimate's upper bound. */
export async function rateCard(
  query: QueryCaller,
  tx: DbTransaction,
  input: { purpose: string; briefTypeCode: string; at: Instant; estimateMaxSeconds: number },
): Promise<UpstreamResult<RateCardFacts>> {
  const subject = paySubjectFor(input.purpose, input.briefTypeCode);
  if (subject === null) return missing('pay', `pay_subject:${input.purpose}`);
  const r = await callUpstream(query, tx, GetRateCard, { paySubject: subject, at: input.at });
  if (!r.ok) return r;
  const card = r.value;
  if (card === null) return missing('pay', 'rate_card');
  const cap =
    card.capSeconds ??
    (card.overrunCapKind === 'multiple_of_estimate_max' && card.overrunCapMultipleBps !== null ? Math.ceil((input.estimateMaxSeconds * card.overrunCapMultipleBps) / 10_000) : null);
  if (cap === null || cap <= 0) return missing('pay', 'overrun_cap');
  if (!isRateUnit(card.rateUnit)) return missing('pay', `rate_unit:${card.rateUnit}`);
  return { ok: true, value: { capSeconds: cap, rate: { amountMinor: card.rateMinor, unit: card.rateUnit, currency: card.currency } } };
}

// ---- 12 Vetting --------------------------------------------------------------------------------------------------

export interface QualificationRunFacts {
  readonly attemptId: string;
  readonly practitionerId: string;
  readonly poolId: string;
  readonly briefCount: number;
  readonly briefTypeIds: readonly string[];
  readonly standardVersionId: string;
  readonly estimate: { minSeconds: number; maxSeconds: number };
  readonly resumeBy: string;
}

/** 12 `GetQualificationRunSpec` (35 R-070): the attempt's pool, count, types and pinned Standard. */
export async function qualificationRunSpec(query: QueryCaller, tx: DbTransaction, input: { attemptId: string }): Promise<UpstreamResult<QualificationRunFacts>> {
  const r = await callUpstream(query, tx, GetQualificationRunSpec, { attemptId: input.attemptId });
  if (!r.ok) return r;
  const s = r.value;
  if (s === null) return missing('vetting', 'attempt');
  if (s.status !== 'in_progress') return missing('vetting', `attempt_status:${s.status}`);
  if (s.standardVersionId === null) return missing('vetting', 'standard_version');
  return {
    ok: true,
    value: {
      attemptId: s.attemptId,
      practitionerId: s.practitionerId,
      poolId: s.itemPoolId,
      briefCount: s.briefCount,
      briefTypeIds: s.briefTypeIds,
      standardVersionId: s.standardVersionId,
      estimate: { minSeconds: s.estimateMinSeconds, maxSeconds: s.estimateMaxSeconds },
      resumeBy: s.resumeBy,
    },
  };
}

// ---- 14 Staffing -------------------------------------------------------------------------------------------------

export interface PlacementFacts {
  readonly placementId: string;
  readonly engagementId: string;
  readonly practitionerId: string;
  readonly status: 'onboarding' | 'active' | 'ending' | 'ended';
  readonly lockedRate: { amountMinor: string; unit: RateUnit; currency: string } | null;
  readonly readyAt: string | null;
}

/** 14 `GetPlacementTerms`: placement facts when an event payload does not carry them (locked rate, readiness). */
export async function placementTerms(query: QueryCaller, tx: DbTransaction, input: { placementId: string; at?: Instant }): Promise<UpstreamResult<PlacementFacts>> {
  const r = await callUpstream(query, tx, GetPlacementTerms, { placementId: input.placementId, ...(input.at ? { at: input.at } : {}) });
  if (!r.ok) return r;
  const p = r.value;
  return {
    ok: true,
    value: {
      placementId: p.placementId,
      engagementId: p.engagementId,
      practitionerId: p.practitionerId,
      status: p.status,
      lockedRate: { amountMinor: p.lockedRate.amountMinor, unit: p.rateUnit, currency: p.lockedRate.currency },
      readyAt: p.readyAt,
    },
  };
}

/** Placement statuses under which new work may be reserved (14: `ending` keeps work open until the end date). */
export const WORKING_PLACEMENT = new Set<PlacementFacts['status']>(['active', 'ending']);

// ---- 16 Quality --------------------------------------------------------------------------------------------------

/**
 * 16 `ListGoldItemWorkItems` (16 §5.2 via `35` R-070): the work items a set of gold items hold reference verdicts
 * for. `quality.gold_item.retired` names the gold item (16 §5.3) and `RefreshGoldCheckPool` withdraws work items,
 * which are a different id space; the mapping lives in `quality.gold_items.item_id` and 15 may not read
 * `quality.*` (`00` §4). A gold item 16 does not return is left out rather than guessed at, so a wrong or stale
 * id can never withdraw an unrelated item.
 */
export async function goldItemWorkItems(query: QueryCaller, tx: DbTransaction, input: { goldItemIds: readonly string[] }): Promise<UpstreamResult<readonly string[]>> {
  if (input.goldItemIds.length === 0) return { ok: true, value: [] };
  const r = await callUpstream(query, tx, ListGoldItemWorkItems, { goldItemIds: [...input.goldItemIds] });
  if (!r.ok) return r;
  return { ok: true, value: r.value.map((g) => g.itemId) };
}

/**
 * 16 `GetCeilingEligibility` (16 §5.2, caller "15 (ceiling brief reservation)"): whether one Referee may rate one
 * item for the expert ceiling. 16 owns every part of that test (an active Referee qualification in the field, not
 * having authored, reviewed or adjudicated the item, and the per-rater share cap of 16 §4.9.1 step 2); 15 only
 * asks. Fails closed: anything other than an explicit `eligible: true` means the practitioner is not offered the
 * item, so an unavailable 16 issues no ceiling brief rather than one that is not blind.
 */
export async function ceilingEligible(query: QueryCaller, tx: DbTransaction, input: { practitionerId: string; itemId: string; fieldId: string }): Promise<boolean> {
  const r = await callUpstream(query, tx, GetCeilingEligibility, input);
  return r.ok && r.value.eligible;
}

