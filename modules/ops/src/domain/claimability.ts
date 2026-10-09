/**
 * The claimability gate and its moves (25 §3.9, §4.9; AP1, K4, D-73, 35 R-087, R-116). Pure: the command reads the
 * facts, this decides. `claimable` means "ready to announce"; copy goes live only at `claimed`, which only a human
 * announce decision reaches (`AnnounceCommitment`). An objective failure of a claimable or claimed commitment is an
 * automatic revocation; a withdrawn sign-off or a changed parameter set moves it back to `not_claimable`.
 */
import type { Claimability } from './state-machines';

export type GateCondition =
  | 'owner_set'
  | 'version_effective'
  | 'parameters_effective'
  | 'controls_passing'
  | 'metrics_live'
  | 'signoffs_valid'
  | 'staffing_sufficient';

export const GATE_ORDER: readonly GateCondition[] = ['owner_set', 'version_effective', 'parameters_effective', 'controls_passing', 'metrics_live', 'signoffs_valid', 'staffing_sufficient'];

export interface ControlFacts {
  readonly controlKey: string;
  readonly probeKind: 'ci_only' | 'prod_probe' | 'both';
  readonly isRequiredForClaim: boolean;
  readonly twoPersonRuleKey: string | null;
  /** Latest result per environment with its time (epoch ms). */
  readonly latestCi: { readonly outcome: string; readonly runAtMs: number } | null;
  readonly latestProduction: { readonly outcome: string; readonly runAtMs: number } | null;
}

export interface SignoffFacts {
  readonly fn: 'ops' | 'legal' | 'finance';
  readonly signerId: string;
  /** Latest action of this signer for this function on the version. */
  readonly action: 'sign' | 'withdraw';
  readonly parameterSetSha256: string;
  readonly recordedAtMs: number;
}

export interface GateFacts {
  readonly ownerSet: boolean;
  readonly versionEffective: boolean;
  readonly parameterKeys: readonly string[];
  readonly parametersEffective: ReadonlySet<string>;
  readonly controls: readonly ControlFacts[];
  readonly nowMs: number;
  readonly maxResultAgeDays: number;
  readonly metricKeys: readonly string[];
  /** Metric keys whose 20 status is `live_internal` or `published`; null when 20 cannot answer (fail closed). */
  readonly liveMetrics: ReadonlySet<string> | null;
  readonly signoffs: readonly SignoffFacts[];
  readonly currentParameterSetSha256: string;
  readonly minDistinctSigners: number;
  /** Revoked commitments need sign-offs dated after the revocation (§3.9 revoked → claimable). */
  readonly revokedAtMs: number | null;
  readonly requiresTwoPerson: boolean;
  /** Eligible humans per SoD rule key the controls name. */
  readonly eligibleByRule: ReadonlyMap<string, number>;
  readonly minEligibleHumans: number;
}

export interface GateCheck {
  readonly condition: GateCondition;
  readonly passes: boolean;
  readonly detail: string | null;
}

const DAY_MS = 86_400_000;

function controlPasses(c: ControlFacts, nowMs: number, maxAgeDays: number): boolean {
  const fresh = (r: ControlFacts['latestCi']) => r !== null && r.outcome === 'pass' && nowMs - r.runAtMs <= maxAgeDays * DAY_MS;
  if (!fresh(c.latestCi)) return false;
  if (c.probeKind !== 'ci_only' && !fresh(c.latestProduction)) return false;
  return true;
}

/** Which functions have a valid sign-off for the current parameter set, and by how many distinct people. */
export function validSignoffs(f: Pick<GateFacts, 'signoffs' | 'currentParameterSetSha256' | 'revokedAtMs'>): { functions: Set<string>; people: Set<string> } {
  const functions = new Set<string>();
  const people = new Set<string>();
  for (const s of f.signoffs) {
    if (s.action !== 'sign' || s.parameterSetSha256 !== f.currentParameterSetSha256) continue;
    if (f.revokedAtMs !== null && s.recordedAtMs <= f.revokedAtMs) continue;
    functions.add(s.fn);
    people.add(s.signerId);
  }
  return { functions, people };
}

export function evaluateGate(f: GateFacts): GateCheck[] {
  const required = f.controls.filter((c) => c.isRequiredForClaim);
  const failing = required.filter((c) => !controlPasses(c, f.nowMs, f.maxResultAgeDays)).map((c) => c.controlKey);
  const missingParams = f.parameterKeys.filter((k) => !f.parametersEffective.has(k));
  const notLive = f.liveMetrics === null ? f.metricKeys : f.metricKeys.filter((k) => !f.liveMetrics!.has(k));
  const { functions, people } = validSignoffs(f);
  const missingFns = (['ops', 'legal', 'finance'] as const).filter((x) => !functions.has(x));
  const rules = [...new Set(f.controls.map((c) => c.twoPersonRuleKey).filter((x): x is string => x !== null))];
  const short = rules.filter((r) => (f.eligibleByRule.get(r) ?? 0) < f.minEligibleHumans);
  return [
    { condition: 'owner_set', passes: f.ownerSet, detail: null },
    { condition: 'version_effective', passes: f.versionEffective, detail: null },
    { condition: 'parameters_effective', passes: missingParams.length === 0, detail: missingParams.join(', ') || null },
    { condition: 'controls_passing', passes: required.length > 0 && failing.length === 0, detail: required.length === 0 ? 'no required controls' : failing.join(', ') || null },
    { condition: 'metrics_live', passes: f.metricKeys.length > 0 && notLive.length === 0, detail: f.liveMetrics === null ? 'ledger unavailable' : notLive.join(', ') || null },
    { condition: 'signoffs_valid', passes: missingFns.length === 0 && people.size >= f.minDistinctSigners, detail: missingFns.length > 0 ? `missing ${missingFns.join(', ')}` : people.size < f.minDistinctSigners ? `${people.size} distinct signer(s)` : null },
    { condition: 'staffing_sufficient', passes: !f.requiresTwoPerson || short.length === 0, detail: short.join(', ') || null },
  ];
}

export function gatePasses(checks: readonly GateCheck[]): boolean {
  return checks.every((c) => c.passes);
}

export type RevocationKind = 'auto_revoked_test_failed' | 'auto_revoked_staffing' | 'auto_revoked_parameter_missing';

export type ClaimabilityMove =
  | { readonly kind: 'none' }
  | { readonly kind: 'to_claimable'; readonly eventKind: 'signoff_complete' | 're_signed' }
  | { readonly kind: 'to_not_claimable'; readonly eventKind: 'signoff_withdrawn' }
  | { readonly kind: 'revoke'; readonly eventKind: RevocationKind };

/**
 * What `RecomputeClaimability` does from the current claimability and the gate (25 §4.9 flowchart). Objective
 * failures of controls, staffing or parameters revoke; anything else (sign-off withdrawn, version, owner, metric)
 * moves `claimable` back to `not_claimable` and leaves `claimed` to a human (a breach-rate revocation is a human
 * decision, A-27 §3).
 */
export function decideMove(current: Claimability, checks: readonly GateCheck[]): ClaimabilityMove {
  const passes = gatePasses(checks);
  if (passes) {
    if (current === 'not_claimable') return { kind: 'to_claimable', eventKind: 'signoff_complete' };
    if (current === 'revoked') return { kind: 'to_claimable', eventKind: 're_signed' };
    return { kind: 'none' };
  }
  if (current === 'claimable' || current === 'claimed') {
    const failed = new Set(checks.filter((c) => !c.passes).map((c) => c.condition));
    if (failed.has('controls_passing')) return { kind: 'revoke', eventKind: 'auto_revoked_test_failed' };
    if (failed.has('staffing_sufficient')) return { kind: 'revoke', eventKind: 'auto_revoked_staffing' };
    if (failed.has('parameters_effective')) return { kind: 'revoke', eventKind: 'auto_revoked_parameter_missing' };
    if (current === 'claimable') return { kind: 'to_not_claimable', eventKind: 'signoff_withdrawn' };
  }
  return { kind: 'none' };
}

/** The canonical string whose SHA-256 is a sign-off's `parameter_set_sha256` (25 §2.2.25): sorted `key@version`. */
export function parameterSetCanonical(params: readonly { readonly key: string; readonly versionNo: number | null }[]): string {
  return [...params]
    .map((p) => `${p.key}@${p.versionNo ?? 'unset'}`)
    .sort()
    .join('\n');
}

/** The sign-off role per function (25 §2.2.25 `signer_id`): ops lead (`data_owner`), Legal, Finance. */
export const SIGNOFF_ROLE: Readonly<Record<'ops' | 'legal' | 'finance', string>> = { ops: 'data_owner', legal: 'legal_approver', finance: 'finance_approver' };
