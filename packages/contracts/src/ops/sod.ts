/**
 * The separation-of-duties catalogue (blueprint Ops §0.5, 25 §4.12) as a pure, versioned policy that every module
 * imports from `@pantheons/contracts/ops` (35 R-145; modules import only contracts packages, ADR-0026). It holds no
 * state: callers pass the actor, the second approver, the case's conflict exclusion set (18) and, where a rule has a
 * field gate, whether the actor is qualified. Every rule has an enforcement control and test in `ops.enforcement_controls`
 * (`two_person_rule_key`).
 */

export const SOD_POLICY_VERSION = 1 as const;

export type SodErrorCode =
  | 'OPS.FIELD_QUALIFICATION_REQUIRED'
  | 'OPS.ACTOR_EXCLUDED'
  | 'OPS.SECOND_APPROVER_REQUIRED'
  | 'OPS.APPROVER_ROLE_NOT_PERMITTED'
  | 'OPS.APPROVER_NOT_INDEPENDENT';

export interface SodRule {
  readonly key: string;
  /** `<module>.<Command>` that the rule guards (the first one is the deciding command). */
  readonly actions: readonly string[];
  readonly owningModule: string;
  /** Roles that may act; empty means "any staff role the command itself authorises". */
  readonly actorRoles: readonly string[];
  /**
   * Roles that may be the second approver. Empty with `twoPerson = false` means no second approver (independence
   * through exclusions only). `parameter:<key>` means the roles come from a commitment parameter at decision time.
   */
  readonly approverRoles: readonly string[];
  readonly twoPerson: boolean;
  /** The approver must come from a different team than the actor. */
  readonly differentTeam: boolean | 'when_owner_proposed';
  /** Field qualification gate (C10): the actor holds a qualification in the field or its taxonomy parent. */
  readonly fieldGate: boolean | 'when_quality_based';
  /** Commitments the rule protects (A-27 two-person staffing check, 25 §4.9 G7). */
  readonly commitments: readonly string[];
  readonly note?: string;
}

const rule = (r: SodRule): SodRule => r;

/** 25 §4.12, row for row. */
export const sodRules: readonly SodRule[] = [
  rule({ key: 'restriction.impose', actions: ['ops.ApproveRestriction', 'standing.ImposeRestriction'], owningModule: 'ops', actorRoles: ['ts_investigator', 'ts_lead'], approverRoles: ['ts_lead', 'legal_approver'], twoPerson: true, differentTeam: true, fieldGate: false, commitments: ['C4'] }),
  rule({ key: 'fraud.find', actions: ['ops.ApproveFraudFinding'], owningModule: 'ops', actorRoles: ['ts_investigator', 'ts_lead'], approverRoles: ['parameter:C5.fraud_approver_roles'], twoPerson: true, differentTeam: true, fieldGate: false, commitments: ['C5'] }),
  rule({ key: 'case.account_waiver', actions: ['ops.WaiveAccountRequest'], owningModule: 'ops', actorRoles: ['ts_investigator', 'ts_lead'], approverRoles: ['legal_approver'], twoPerson: true, differentTeam: true, fieldGate: false, commitments: ['C4'] }),
  rule({ key: 'protective_lock.review', actions: ['ops.ReviewProtectiveLock'], owningModule: 'ops', actorRoles: [], approverRoles: ['ts_lead'], twoPerson: true, differentTeam: false, fieldGate: false, commitments: ['C4'], note: 'The applier never reviews; a ts_lead reviews after the fact.' }),
  rule({ key: 'commitment.parameter', actions: ['ops.ApproveCommitmentParameter'], owningModule: 'ops', actorRoles: [], approverRoles: ['commitment_owner', 'data_owner', 'legal_approver', 'finance_approver'], twoPerson: true, differentTeam: 'when_owner_proposed', fieldGate: false, commitments: [] }),
  rule({ key: 'exposure_cap.override', actions: ['ops.ApproveExposureCapOverride'], owningModule: 'ops', actorRoles: ['delivery_lead', 'welfare_lead'], approverRoles: ['welfare_lead'], twoPerson: true, differentTeam: true, fieldGate: false, commitments: ['C14'] }),
  rule({ key: 'signal_input.reclassify', actions: ['ops.SetSignalInputClass'], owningModule: 'ops', actorRoles: ['data_owner'], approverRoles: ['legal_approver'], twoPerson: true, differentTeam: true, fieldGate: false, commitments: ['C9'] }),
  rule({ key: 'pay.hold', actions: ['pay.CreateHold'], owningModule: 'pay', actorRoles: ['finance_preparer'], approverRoles: ['finance_approver'], twoPerson: true, differentTeam: false, fieldGate: false, commitments: ['C5'] }),
  rule({ key: 'pay.run', actions: ['pay.ApprovePayRun'], owningModule: 'pay', actorRoles: ['finance_preparer'], approverRoles: ['finance_approver'], twoPerson: true, differentTeam: false, fieldGate: false, commitments: ['C5'] }),
  rule({ key: 'pay.clawback', actions: ['pay.ForfeitHeldLines'], owningModule: 'pay', actorRoles: ['finance_approver'], approverRoles: [], twoPerson: false, differentTeam: false, fieldGate: false, commitments: ['C5'], note: 'Requires an approved fraud finding (ops.case.fraud_finding_recorded) naming the lines.' }),
  rule({ key: 'standards.publish', actions: ['labs.PublishStandardRelease'], owningModule: 'labs', actorRoles: [], approverRoles: ['standards_author'], twoPerson: true, differentTeam: true, fieldGate: true, commitments: ['C3'] }),
  rule({ key: 'engagement.end_early', actions: ['staffing.IssueEndingNotices'], owningModule: 'staffing', actorRoles: ['delivery_lead'], approverRoles: ['supply_ops'], twoPerson: true, differentTeam: true, fieldGate: 'when_quality_based', commitments: ['C2'] }),
  rule({ key: 'ledger.freeze', actions: ['ledger.FreezeQuarter'], owningModule: 'ledger', actorRoles: ['data_owner'], approverRoles: ['legal_approver', 'finance_approver'], twoPerson: true, differentTeam: true, fieldGate: false, commitments: ['C6'] }),
  rule({ key: 'staff_access.grant_above_read', actions: ['iam.GrantStaffAccess'], owningModule: 'iam', actorRoles: ['security_admin'], approverRoles: ['manager_of_grantee'], twoPerson: true, differentTeam: true, fieldGate: false, commitments: ['C16'] }),
  rule({ key: 'vetting.decide', actions: ['vetting.DecideApplication'], owningModule: 'vetting', actorRoles: ['vetting_reviewer'], approverRoles: ['vetting_reviewer'], twoPerson: false, differentTeam: false, fieldGate: true, commitments: ['C8'], note: 'A second reviewer in medicine and law (D-47).' }),
  rule({ key: 'challenge.decide', actions: ['quality.DecideChallenge'], owningModule: 'quality', actorRoles: [], approverRoles: [], twoPerson: false, differentTeam: false, fieldGate: true, commitments: ['C10'], note: 'Decided by a second Referee.' }),
  rule({ key: 'appeal.decide', actions: ['standing.PublishAppealDecision'], owningModule: 'standing', actorRoles: ['appeals_reviewer'], approverRoles: [], twoPerson: false, differentTeam: false, fieldGate: 'when_quality_based', commitments: ['C4'], note: 'Independence through conflict exclusions.' }),
];

export const sodPolicy = {
  version: SOD_POLICY_VERSION,
  rules: sodRules,
  get(key: string): SodRule | undefined {
    return sodRules.find((r) => r.key === key);
  },
} as const;

export interface SodCheckInput {
  readonly ruleKey: string;
  readonly actorUserId: string;
  readonly actorRoles?: readonly string[];
  readonly actorTeam?: string | null;
  /** The practitioner (or other subject) the decision is about, as a user id: never the actor or approver. */
  readonly subjectUserId?: string | null;
  readonly secondApproverUserId?: string | null;
  readonly secondApproverRoles?: readonly string[];
  readonly secondApproverTeam?: string | null;
  /** Resolved approver roles when the rule names `parameter:<key>` (e.g. C5.fraud_approver_roles). */
  readonly resolvedApproverRoles?: readonly string[];
  /** 18's exclusion set for the case (user ids). */
  readonly excludedUserIds?: readonly string[];
  /** For the field gate: whether the actor is qualified in the field or its taxonomy parent. */
  readonly actorFieldQualified?: boolean;
  /** For `when_owner_proposed` / `when_quality_based`. */
  readonly ownerProposed?: boolean;
  readonly qualityBased?: boolean;
}

export type SodCheckResult = { readonly ok: true; readonly rule: SodRule } | { readonly ok: false; readonly code: SodErrorCode; readonly rule?: SodRule };

/** The 25 §4.12 flowchart: field gate → exclusions → two-person → independence. Unknown rule keys fail closed. */
export function assertSeparationOfDuties(input: SodCheckInput): SodCheckResult {
  const r = sodPolicy.get(input.ruleKey);
  if (!r) return { ok: false, code: 'OPS.SECOND_APPROVER_REQUIRED' };
  const excluded = new Set(input.excludedUserIds ?? []);
  const fieldGate = r.fieldGate === true || (r.fieldGate === 'when_quality_based' && input.qualityBased === true);
  if (fieldGate && input.actorFieldQualified !== true) return { ok: false, code: 'OPS.FIELD_QUALIFICATION_REQUIRED', rule: r };
  if (excluded.has(input.actorUserId) || (input.subjectUserId != null && input.subjectUserId === input.actorUserId)) {
    return { ok: false, code: 'OPS.ACTOR_EXCLUDED', rule: r };
  }
  if (!r.twoPerson) return { ok: true, rule: r };
  const second = input.secondApproverUserId ?? null;
  if (second === null || second === input.actorUserId) return { ok: false, code: 'OPS.SECOND_APPROVER_REQUIRED', rule: r };
  const roles = r.approverRoles.some((x) => x.startsWith('parameter:')) ? (input.resolvedApproverRoles ?? []) : r.approverRoles;
  const approverRoles = input.secondApproverRoles ?? [];
  const symbolic = new Set(['commitment_owner', 'manager_of_grantee', 'standards_author']);
  const concrete = roles.filter((x) => !symbolic.has(x));
  if (concrete.length > 0 && roles.length === concrete.length && !approverRoles.some((x) => concrete.includes(x))) {
    return { ok: false, code: 'OPS.APPROVER_ROLE_NOT_PERMITTED', rule: r };
  }
  if (excluded.has(second) || (input.subjectUserId != null && input.subjectUserId === second)) return { ok: false, code: 'OPS.APPROVER_NOT_INDEPENDENT', rule: r };
  const differentTeam = r.differentTeam === true || (r.differentTeam === 'when_owner_proposed' && input.ownerProposed === true);
  if (differentTeam && input.actorTeam != null && input.secondApproverTeam != null && input.actorTeam === input.secondApproverTeam) {
    return { ok: false, code: 'OPS.APPROVER_NOT_INDEPENDENT', rule: r };
  }
  return { ok: true, rule: r };
}

/** The concrete staff roles that can be a rule's second approver (for staffing sufficiency counts). */
export function approverRolesOf(r: SodRule, resolved: readonly string[] = []): string[] {
  const out = new Set<string>();
  for (const role of r.approverRoles) {
    if (role.startsWith('parameter:')) for (const x of resolved) out.add(x);
    else if (role !== 'commitment_owner' && role !== 'manager_of_grantee') out.add(role);
  }
  return [...out];
}
