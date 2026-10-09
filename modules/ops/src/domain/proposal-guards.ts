/**
 * The C4 guards G1–G10 of 25 §4.2 as one pure function over facts the command has read. `ProposeRestriction` runs
 * G1–G9; `ApproveRestriction` re-runs G1–G9 and adds G10. The database (`ops.assert_proposal_guards`) repeats the
 * structural ones so a bypass fails closed. A lab's request alone is never evidence (25 §4.13): it is simply not a
 * finding with evidence, so G2 refuses it.
 */
import type { OpsErrorName } from './errors';

export type RestrictionScope = 'engagement' | 'new_briefs' | 'referee' | 'account';
export type EvidenceRole = 'rule_output' | 'corroborating' | 'primary' | 'practitioner_account' | 'analysis';

/** Narrowest first: the order a least-restrictive check walks (18 `standing.scope_rank`). */
export const SCOPE_ORDER: readonly RestrictionScope[] = ['engagement', 'referee', 'new_briefs', 'account'];

export const PREVIEW_CHECKS = ['reason_specific', 'evidence_visible_or_redacted', 'review_route_shown', 'pay_effect_stated', 'no_banned_words', 'dr_id_placeholder'] as const;
export type PreviewCheck = (typeof PREVIEW_CHECKS)[number];
export type PreviewChecklist = Readonly<Record<PreviewCheck, boolean>>;

/** Stand-alone reason codes the playbook calls pretexts (blueprint Ops §0.6). */
export const BANNED_STANDALONE_CODES = ['quality', 'fit', 'calibration_drift', 'irregular_activity', 'performance'] as const;

export interface GuardFinding {
  readonly id: string;
  readonly kind: 'assert' | 'withdraw';
  readonly category: 'conduct' | 'identity' | 'payment' | 'authenticity' | 'confidentiality' | 'analysis';
  readonly ruleRef: string | null;
  readonly withdrawn: boolean;
}

export interface GuardEvidence {
  readonly evidenceItemId: string;
  readonly findingId: string | null;
  readonly role: EvidenceRole;
  readonly isDetectorOutput: boolean;
  readonly isPractitionerVisible: boolean;
  readonly redactionReasonCode: string | null;
}

export interface GuardFacts {
  readonly caseType: string;
  readonly stage: string;
  readonly approving: boolean;
  readonly actor: { readonly userId: string; readonly isAssignee: boolean; readonly isTsLead: boolean; readonly excluded: boolean };
  readonly findings: readonly GuardFinding[];
  /** Current locker (latest link per item and finding). */
  readonly evidence: readonly GuardEvidence[];
  readonly independentSignalCount: number;
  readonly account: { readonly status: 'not_requested' | 'requested' | 'received' | 'waived'; readonly dueAtPassed: boolean };
  readonly proposal: {
    readonly scope: RestrictionScope;
    readonly isInterim: boolean;
    readonly leastRestrictiveRationale: boolean;
    readonly reasonCode: string;
    readonly reasonCodeCurrent: boolean;
    readonly reasoningLength: number;
    readonly evidenceItemIds: readonly string[];
    readonly payEffect: 'none' | 'hold_lines' | 'fraud_finding_required';
    readonly holdIds: readonly string[];
    readonly checklist: Partial<Record<PreviewCheck, boolean>>;
    readonly proposedBy: string | null;
  };
  readonly minReasoningChars: number;
  readonly permittedInterimScopes: readonly string[] | null;
  /** Holds active and linked to this case (17 `ListHoldsForCase`); null when 17 cannot answer (fail closed). */
  readonly linkedActiveHoldIds: readonly string[] | null;
  /** G10 */
  readonly approver?: { readonly userId: string; readonly excluded: boolean; readonly hasApprovePermission: boolean; readonly isSystem: boolean };
}

export interface GuardFailure {
  readonly guard: `G${number}`;
  readonly error: OpsErrorName | 'standingReasonCodeInvalid' | 'standingRestrictionRequiresEvidence';
  readonly detail?: string;
}

const activeAsserts = (f: readonly GuardFinding[]) => f.filter((x) => x.kind === 'assert' && !x.withdrawn);

/** Every failing guard, in order (the A-22 "Propose disabled with checklist"); empty means all pass. */
export function evaluateProposalGuards(facts: GuardFacts): GuardFailure[] {
  const out: GuardFailure[] = [];
  const p = facts.proposal;
  // G1
  const expectedStage = facts.approving ? 'restriction_proposed' : 'investigating';
  if (facts.stage !== expectedStage) out.push({ guard: 'G1', error: 'caseNotAssignedToActor', detail: `case is ${facts.stage}` });
  else if (!facts.approving && !facts.actor.isAssignee && !facts.actor.isTsLead) out.push({ guard: 'G1', error: 'caseNotAssignedToActor' });
  if (facts.actor.excluded) out.push({ guard: 'G1', error: 'actorExcluded' });
  // G2
  const asserts = activeAsserts(facts.findings);
  const withRule = asserts.filter((f) => f.ruleRef !== null && f.ruleRef.trim() !== '');
  if (withRule.length === 0) out.push({ guard: 'G2', error: 'findingRequiresEvidence', detail: 'no active finding citing a rule' });
  const unsupported = asserts.filter(
    (f) => f.category !== 'analysis' && !facts.evidence.some((e) => e.findingId === f.id && e.role !== 'rule_output'),
  );
  if (unsupported.length > 0) out.push({ guard: 'G2', error: 'findingRequiresEvidence', detail: `${unsupported.length} finding(s) rest on rule outputs only` });
  // G3 (C16)
  if (facts.caseType === 'undisclosed_ai_use') {
    const nonDetector = facts.evidence.some((e) => !e.isDetectorOutput);
    const analysis = asserts.some((f) => f.category === 'analysis');
    if (facts.independentSignalCount < 2 || !nonDetector || !analysis) out.push({ guard: 'G3', error: 'detectorOnlyEvidence' });
  }
  // G4
  const accountOk = facts.account.status === 'received' || facts.account.status === 'waived' || (facts.account.status === 'requested' && facts.account.dueAtPassed);
  if (!accountOk) out.push({ guard: 'G4', error: 'practitionerAccountMissing' });
  // G5
  if (p.scope === 'account' && !p.leastRestrictiveRationale) out.push({ guard: 'G5', error: 'scopeNotLeastRestrictive' });
  if (p.isInterim) {
    if (facts.permittedInterimScopes === null) out.push({ guard: 'G5', error: 'parameterNotSet', detail: 'C4.permitted_interim_scopes' });
    else if (!facts.permittedInterimScopes.includes(p.scope)) out.push({ guard: 'G5', error: 'interimScopeNotPermitted', detail: p.scope });
  }
  // G6
  const code = p.reasonCode.split('/')[1] ?? '';
  if (!p.reasonCode.startsWith('RESTRICT/') || !p.reasonCodeCurrent || (BANNED_STANDALONE_CODES as readonly string[]).includes(code)) {
    out.push({ guard: 'G6', error: 'standingReasonCodeInvalid', detail: p.reasonCode });
  }
  if (p.reasoningLength < facts.minReasoningChars) out.push({ guard: 'G6', error: 'reasoningTooShort', detail: `minimum ${facts.minReasoningChars}` });
  // G7
  const locker = new Map(facts.evidence.map((e) => [e.evidenceItemId, e]));
  if (p.evidenceItemIds.length === 0) out.push({ guard: 'G7', error: 'standingRestrictionRequiresEvidence' });
  for (const id of p.evidenceItemIds) {
    const e = locker.get(id);
    if (!e || (!e.isPractitionerVisible && e.redactionReasonCode === null)) {
      out.push({ guard: 'G7', error: 'standingRestrictionRequiresEvidence', detail: id });
      break;
    }
  }
  // G8
  if (p.payEffect === 'hold_lines') {
    if (facts.linkedActiveHoldIds === null) out.push({ guard: 'G8', error: 'dependencyUnavailable', detail: 'pay.ListHoldsForCase' });
    else if (p.holdIds.length === 0 || p.holdIds.some((h) => !facts.linkedActiveHoldIds!.includes(h))) out.push({ guard: 'G8', error: 'holdNotLinked' });
  }
  // G9
  const missing = PREVIEW_CHECKS.filter((k) => p.checklist[k] !== true);
  if (missing.length > 0) out.push({ guard: 'G9', error: 'previewChecklistIncomplete', detail: missing.join(',') });
  // G10
  if (facts.approving) {
    const a = facts.approver;
    if (!a || a.isSystem) out.push({ guard: 'G10', error: 'secondApproverRequired' });
    else {
      if (a.userId === p.proposedBy) out.push({ guard: 'G10', error: 'secondApproverRequired' });
      if (a.excluded) out.push({ guard: 'G10', error: 'actorExcluded' });
      if (!a.hasApprovePermission) out.push({ guard: 'G10', error: 'approverRoleNotPermitted' });
    }
  }
  return out;
}

/** The narrowest scope among the candidates that the case's findings call for (used for the least-restrictive hint). */
export function narrowerScopes(scope: RestrictionScope): RestrictionScope[] {
  const i = SCOPE_ORDER.indexOf(scope);
  return SCOPE_ORDER.slice(0, Math.max(i, 0));
}

/**
 * The parts of the preview checklist the server can decide itself (G9), merged with the investigator's ticks for
 * the rest. A tick can never turn a server-false into true.
 */
export function serverChecklist(input: {
  readonly ticks: { readonly [K in PreviewCheck]?: boolean | undefined };
  readonly reasoningLength: number;
  readonly minReasoningChars: number;
  readonly evidenceOk: boolean;
  readonly bannedTerms: readonly string[];
  readonly snapshotText: string | null;
  readonly payEffect: string;
}): PreviewChecklist {
  const text = input.snapshotText ?? '';
  return {
    reason_specific: input.ticks.reason_specific === true && input.reasoningLength >= input.minReasoningChars,
    evidence_visible_or_redacted: input.ticks.evidence_visible_or_redacted === true && input.evidenceOk,
    review_route_shown: input.ticks.review_route_shown === true && text.length > 0,
    pay_effect_stated: input.ticks.pay_effect_stated === true && input.payEffect.length > 0,
    no_banned_words: input.bannedTerms.length === 0 && text.length > 0,
    dr_id_placeholder: input.ticks.dr_id_placeholder === true && text.length > 0,
  };
}
