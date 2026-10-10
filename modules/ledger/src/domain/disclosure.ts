/**
 * Disclosure control (20 §4.3, C15, C20): pure functions that decide, per result cell and audience, whether a value
 * may be shown. Every threshold arrives as an argument read through `getParameter` (LED-15: no literal thresholds
 * here). A threshold that could not be read is `null` and suppresses (fail closed, AP11).
 *
 * Rules implemented (numbers as in 20 §4.3):
 *   1  k by audience and privacy unit
 *   2  n counts distinct contributors (person units: a cell from fewer than k people is suppressed)
 *   3  dominance on money sums
 *   5  complementary suppression in a one-dimensional breakdown (additive components only)
 *   6  nested periods for the lab audience (additive components only)
 *   7  cross-audience differencing of public additive cells against one tenant's share
 * Rule 4 (one-dimensional breakdowns) is structural: cells carry one scope only.
 */

export const DISCLOSURES = ['ok', 'below_min_n', 'complementary', 'dominance', 'not_applicable'] as const;
export type Disclosure = (typeof DISCLOSURES)[number];

export const PRIVACY_UNITS = ['practitioner', 'case', 'project', 'pay_run', 'item', 'batch', 'engagement'] as const;
export type PrivacyUnit = (typeof PRIVACY_UNITS)[number];

export const VALUE_KINDS = ['count', 'ratio_bps', 'money_minor', 'money_minor_per_hour', 'seconds', 'days', 'coefficient'] as const;
export type ValueKind = (typeof VALUE_KINDS)[number];

export const AUDIENCES = ['staff', 'lab_project', 'public_live', 'public_quarterly'] as const;
export type AudienceCode = (typeof AUDIENCES)[number];

const PERSON_UNITS: ReadonlySet<PrivacyUnit> = new Set(['practitioner', 'case']);

/** Counts and money sums can be added and subtracted; medians, shares and coefficients cannot (rule 5). */
export function isAdditive(kind: ValueKind): boolean {
  return kind === 'count' || kind === 'money_minor';
}

export interface Thresholds {
  /** `C6.public_min_n` (person units, public). */
  readonly publicMinN: number | null;
  /** `C6.public_min_projects` (project unit, public). */
  readonly publicMinProjects: number | null;
  /** `ledger.nonperson_min_n`. */
  readonly nonpersonMinN: number | null;
  /** `ledger.project_min_n` (person units, lab). */
  readonly projectMinN: number | null;
  /** `ledger.dominance_max_share_bps`. */
  readonly dominanceMaxShareBps: number | null;
}

export interface VersionPolicy {
  readonly privacyUnit: PrivacyUnit;
  readonly audiences: readonly string[];
  /** Per-version overrides of the parameter k (`min_n_public`, `min_n_lab`). */
  readonly minNPublic: number | null;
  readonly minNLab: number | null;
  readonly dominanceApplies: boolean;
  /** component key → value kind. */
  readonly componentKinds: Readonly<Record<string, ValueKind>>;
}

export interface Cell {
  readonly scopeType: string;
  readonly scopeKey: string;
  readonly component: string;
  readonly labOrgId: string | null;
  readonly valueInt: bigint | number | null;
  readonly valueDec: string | null;
  readonly n: number;
  readonly distinctContributors: number;
  readonly maxContributorShareBps: number | null;
  readonly maxSingleTenantN: number | null;
}

export interface Verdicts {
  readonly publicDisclosure: Disclosure;
  readonly labDisclosure: Disclosure;
}

export type DisclosureAudience = 'public' | 'lab';

export function targetsPublic(policy: VersionPolicy): boolean {
  return policy.audiences.includes('public_live') || policy.audiences.includes('public_quarterly');
}

export function targetsLab(policy: VersionPolicy): boolean {
  return policy.audiences.includes('lab_project');
}

/** Rule 1: the k for an audience and privacy unit; null when the parameter is unavailable. */
export function kFor(audience: DisclosureAudience, policy: VersionPolicy, t: Thresholds): number | null {
  const person = PERSON_UNITS.has(policy.privacyUnit);
  if (audience === 'public') {
    if (policy.minNPublic !== null) return policy.minNPublic;
    if (person) return t.publicMinN;
    if (policy.privacyUnit === 'project') return t.publicMinProjects;
    return t.nonpersonMinN;
  }
  if (policy.minNLab !== null) return policy.minNLab;
  if (person) return t.projectMinN;
  return 1;
}

function hasValue(c: Cell): boolean {
  return c.valueInt !== null || c.valueDec !== null;
}

/** Rules 1–3 for one cell and one audience. */
export function baseVerdict(c: Cell, audience: DisclosureAudience, policy: VersionPolicy, t: Thresholds): Disclosure {
  if (!hasValue(c)) return 'not_applicable';
  const tenantScope = c.scopeType === 'project' || c.scopeType === 'lab';
  if (audience === 'public' && (!targetsPublic(policy) || tenantScope)) return 'not_applicable';
  if (audience === 'lab' && (!targetsLab(policy) || !tenantScope)) return 'not_applicable';
  const k = kFor(audience, policy, t);
  if (k === null) return 'below_min_n';
  if (c.n < k) return 'below_min_n';
  if (PERSON_UNITS.has(policy.privacyUnit) && c.distinctContributors < k) return 'below_min_n';
  const kind = policy.componentKinds[c.component];
  if (policy.dominanceApplies && kind === 'money_minor') {
    if (t.dominanceMaxShareBps === null) return 'dominance';
    if ((c.maxContributorShareBps ?? 10000) > t.dominanceMaxShareBps) return 'dominance';
  }
  return 'ok';
}

/**
 * Rule 5 for one audience: in each (component, scope_type) breakdown of an additive component, when exactly one cell
 * is suppressed and the network total of that component is published, the next-smallest published cell is also
 * suppressed. Returns the verdicts in the input order.
 */
export function complementaryBreakdownPass(cells: readonly Cell[], verdicts: readonly Disclosure[], policy: VersionPolicy): Disclosure[] {
  const out = [...verdicts];
  const groups = new Map<string, number[]>();
  cells.forEach((c, i) => {
    if (c.scopeType === 'network') return;
    const kind = policy.componentKinds[c.component];
    if (!kind || !isAdditive(kind)) return;
    const key = `${c.component}\u0000${c.scopeType}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  for (const [key, idx] of groups) {
    const component = key.split('\u0000')[0];
    const totalPublished = cells.some((c, i) => c.scopeType === 'network' && c.component === component && out[i] === 'ok');
    if (!totalPublished) continue;
    const suppressed = idx.filter((i) => out[i] !== 'ok' && out[i] !== 'not_applicable');
    if (suppressed.length !== 1) continue;
    const candidates = idx.filter((i) => out[i] === 'ok').sort((a, b) => cells[a]!.n - cells[b]!.n || cells[a]!.scopeKey.localeCompare(cells[b]!.scopeKey));
    const next = candidates[0];
    if (next !== undefined) out[next] = 'complementary';
  }
  return out;
}

/**
 * Rule 7: a public additive cell is suppressed when removing the largest single tenant's share leaves a remainder of
 * 1 … k−1 (a lab could subtract its own figure). A remainder of 0 reveals nothing new.
 */
export function crossAudiencePass(cells: readonly Cell[], verdicts: readonly Disclosure[], policy: VersionPolicy, t: Thresholds): Disclosure[] {
  const k = kFor('public', policy, t);
  return verdicts.map((v, i) => {
    const c = cells[i]!;
    const kind = policy.componentKinds[c.component];
    if (v !== 'ok' || !kind || !isAdditive(kind) || c.maxSingleTenantN === null) return v;
    if (k === null) return 'below_min_n';
    const remainder = c.n - c.maxSingleTenantN;
    return remainder >= 1 && remainder < k ? 'complementary' : v;
  });
}

/** All public and lab verdicts of one computation's cells (rules 1, 2, 3, 5, 7). */
export function discloseCells(cells: readonly Cell[], policy: VersionPolicy, t: Thresholds): Verdicts[] {
  const pub0 = cells.map((c) => baseVerdict(c, 'public', policy, t));
  const pub1 = complementaryBreakdownPass(cells, pub0, policy);
  const pub2 = crossAudiencePass(cells, pub1, policy, t);
  const lab0 = cells.map((c) => baseVerdict(c, 'lab', policy, t));
  const lab1 = complementaryBreakdownPass(cells, lab0, policy);
  return cells.map((_, i) => ({ publicDisclosure: pub2[i]!, labDisclosure: lab1[i]! }));
}

export const PERIOD_RANK: Readonly<Record<string, number>> = { week: 0, month: 1, rolling_30d: 1, quarter: 2, project_to_date: 3 };

export interface PeriodCell {
  readonly periodType: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly n: number;
  readonly disclosure: Disclosure;
}

/**
 * Rule 6 for the lab audience (one project, one additive component): a published parent period minus the sum of its
 * published child periods (the next rank down, fully inside it) must not leave 1 … k−1. The parent is suppressed.
 */
export function nestedPeriodPass(cells: readonly PeriodCell[], k: number | null): Disclosure[] {
  return cells.map((parent) => {
    if (parent.disclosure !== 'ok') return parent.disclosure;
    const rank = PERIOD_RANK[parent.periodType] ?? 0;
    const children = cells.filter(
      (c) => c !== parent && c.disclosure === 'ok' && (PERIOD_RANK[c.periodType] ?? 0) < rank && c.periodType !== 'rolling_30d'
        && c.periodStart >= parent.periodStart && c.periodEnd <= parent.periodEnd,
    );
    if (children.length === 0) return 'ok';
    if (k === null) return 'complementary';
    const childRank = Math.max(...children.map((c) => PERIOD_RANK[c.periodType] ?? 0));
    const remainder = parent.n - children.filter((c) => (PERIOD_RANK[c.periodType] ?? 0) === childRank).reduce((s, c) => s + c.n, 0);
    return remainder >= 1 && remainder < k ? 'complementary' : 'ok';
  });
}
