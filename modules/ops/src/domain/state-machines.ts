/**
 * The state machines of 25 §3 as data. Commands check a transition here before the database guard re-checks it
 * (defence in depth: the ops migrations raise `*_TRANSITION_INVALID` for the same pairs). Pure.
 */

type Pairs<S extends string> = readonly (readonly [S, S])[];

function machine<S extends string>(states: readonly S[], pairs: Pairs<S>) {
  const allowed = new Set(pairs.map(([a, b]) => `${a}>${b}`));
  return {
    states,
    pairs,
    can(from: S, to: S): boolean {
      return allowed.has(`${from}>${to}`);
    },
    terminal(state: S): boolean {
      return !pairs.some(([a]) => a === state);
    },
  };
}

export const SIGNAL_STATUS = ['new', 'triaged_to_case', 'dismissed', 'merged'] as const;
export type SignalStatus = (typeof SIGNAL_STATUS)[number];
/** §3.1 */
export const signalMachine = machine<SignalStatus>(SIGNAL_STATUS, [
  ['new', 'triaged_to_case'],
  ['new', 'dismissed'],
  ['new', 'merged'],
  ['dismissed', 'new'],
]);

export const CASE_STAGES = ['investigating', 'restriction_proposed', 'notice_sent', 'under_review', 'closed'] as const;
export type CaseStage = (typeof CASE_STAGES)[number];
/** §3.2 */
export const caseMachine = machine<CaseStage>(CASE_STAGES, [
  ['investigating', 'restriction_proposed'],
  ['restriction_proposed', 'investigating'],
  ['restriction_proposed', 'notice_sent'],
  ['notice_sent', 'under_review'],
  ['notice_sent', 'closed'],
  ['under_review', 'closed'],
  ['investigating', 'closed'],
]);

export const CASE_OUTCOMES = [
  'no_action', 'coaching', 'restriction_upheld', 'restriction_overturned', 'restriction_lifted', 'fraud_finding_upheld',
  'fraud_finding_reversed', 'referred_to_ending', 'withdrawn',
] as const;
export type CaseOutcome = (typeof CASE_OUTCOMES)[number];
/** §3.2: an investigating case closes only with these. */
export const INVESTIGATING_CLOSE_OUTCOMES: readonly CaseOutcome[] = ['no_action', 'coaching', 'referred_to_ending', 'withdrawn'];

export function closeOutcomeAllowed(stage: CaseStage, outcome: CaseOutcome): boolean {
  if (stage === 'investigating') return INVESTIGATING_CLOSE_OUTCOMES.includes(outcome);
  if (stage === 'notice_sent') return outcome === 'restriction_upheld' || outcome === 'restriction_lifted';
  if (stage === 'under_review') return ['restriction_upheld', 'restriction_overturned', 'fraud_finding_upheld', 'fraud_finding_reversed'].includes(outcome);
  return false;
}

export const PROPOSAL_STATUS = ['draft', 'proposed', 'approved', 'rejected', 'withdrawn', 'superseded'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUS)[number];
/** §3.3 */
export const proposalMachine = machine<ProposalStatus>(PROPOSAL_STATUS, [
  ['draft', 'proposed'],
  ['draft', 'withdrawn'],
  ['proposed', 'approved'],
  ['proposed', 'rejected'],
  ['proposed', 'withdrawn'],
  ['proposed', 'superseded'],
]);

export const FRAUD_STATUS = ['proposed', 'approved', 'rejected', 'withdrawn', 'reversed'] as const;
export type FraudStatus = (typeof FRAUD_STATUS)[number];
/** §3.4 */
export const fraudMachine = machine<FraudStatus>(FRAUD_STATUS, [
  ['proposed', 'approved'],
  ['proposed', 'rejected'],
  ['proposed', 'withdrawn'],
  ['approved', 'reversed'],
]);

export const LOCK_STATUS = ['active', 'confirmed', 'released'] as const;
export type LockStatus = (typeof LOCK_STATUS)[number];
/** §3.5 */
export const lockMachine = machine<LockStatus>(LOCK_STATUS, [
  ['active', 'confirmed'],
  ['active', 'released'],
  ['confirmed', 'released'],
]);

export const PARTICIPATION = ['none', 'opted_in', 'stepped_away'] as const;
export type Participation = (typeof PARTICIPATION)[number];
/** §3.6 (latest consent row; `none` before the first). */
export const participationMachine = machine<Participation>(PARTICIPATION, [
  ['none', 'opted_in'],
  ['opted_in', 'opted_in'],
  ['opted_in', 'stepped_away'],
  ['stepped_away', 'opted_in'],
]);

export const WELFARE_STATUS = ['open', 'acknowledged', 'referred', 'closed'] as const;
export type WelfareStatus = (typeof WELFARE_STATUS)[number];
/** §3.7 */
export const welfareMachine = machine<WelfareStatus>(WELFARE_STATUS, [
  ['open', 'acknowledged'],
  ['acknowledged', 'referred'],
  ['acknowledged', 'closed'],
  ['referred', 'closed'],
  ['open', 'closed'],
]);

export const REFERRAL_STATUS = ['referred', 'declined_by_practitioner', 'provider_unavailable'] as const;
export type ReferralStatus = (typeof REFERRAL_STATUS)[number];
/** §3.8 */
export const referralMachine = machine<ReferralStatus>(REFERRAL_STATUS, [
  ['provider_unavailable', 'referred'],
  ['referred', 'declined_by_practitioner'],
]);

export const CLAIMABILITY = ['not_claimable', 'claimable', 'claimed', 'revoked'] as const;
export type Claimability = (typeof CLAIMABILITY)[number];
/** §3.9 */
export const claimabilityMachine = machine<Claimability>(CLAIMABILITY, [
  ['not_claimable', 'claimable'],
  ['claimable', 'claimed'],
  ['claimed', 'claimable'],
  ['claimable', 'revoked'],
  ['claimed', 'revoked'],
  ['claimable', 'not_claimable'],
  ['revoked', 'claimable'],
]);

export const VERSION_STATUS = ['draft', 'in_signoff', 'effective', 'superseded'] as const;
export type VersionStatus = (typeof VERSION_STATUS)[number];
/** §3.10 */
export const versionMachine = machine<VersionStatus>(VERSION_STATUS, [
  ['draft', 'in_signoff'],
  ['in_signoff', 'draft'],
  ['in_signoff', 'effective'],
  ['effective', 'superseded'],
]);

export const PARAMETER_STATUS = ['proposed', 'approved', 'rejected', 'withdrawn'] as const;
export type ParameterStatus = (typeof PARAMETER_STATUS)[number];
/** §3.11 */
export const parameterMachine = machine<ParameterStatus>(PARAMETER_STATUS, [
  ['proposed', 'approved'],
  ['proposed', 'rejected'],
  ['proposed', 'withdrawn'],
]);

export const RULE_STATUS = ['draft', 'active', 'retired'] as const;
export type RuleStatus = (typeof RULE_STATUS)[number];
/** §3.13 */
export const ruleMachine = machine<RuleStatus>(RULE_STATUS, [
  ['draft', 'active'],
  ['active', 'retired'],
]);
