/**
 * Ops error codes (25 §4.2, §5.1 "Errors" columns, and the database guards of the ops migrations). Commands return
 * these through `fail(...)`; pages map each to a catalogue message `errors.<CODE>` (00 §11, §13).
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const OPS_ERRORS = {
  unknownInput: { code: 'OPS.UNKNOWN_INPUT', category: 'validation' },
  ruleInputForbidden: { code: 'OPS.RULE_INPUT_FORBIDDEN', category: 'precondition' },
  ruleInputNotDisclosed: { code: 'OPS.RULE_INPUT_NOT_DISCLOSED', category: 'precondition' },
  ruleInactive: { code: 'OPS.RULE_INACTIVE', category: 'precondition' },
  spywareInputImmutable: { code: 'OPS.SPYWARE_INPUT_IMMUTABLE', category: 'precondition' },
  secondApproverRequired: { code: 'OPS.SECOND_APPROVER_REQUIRED', category: 'precondition' },
  approverRoleNotPermitted: { code: 'OPS.APPROVER_ROLE_NOT_PERMITTED', category: 'forbidden' },
  approverNotIndependent: { code: 'OPS.APPROVER_NOT_INDEPENDENT', category: 'forbidden' },
  fieldQualificationRequired: { code: 'OPS.FIELD_QUALIFICATION_REQUIRED', category: 'forbidden' },
  actorExcluded: { code: 'OPS.ACTOR_EXCLUDED', category: 'forbidden' },
  bulkDismissSeverity: { code: 'OPS.BULK_DISMISS_SEVERITY', category: 'validation' },
  mergeSubjectMismatch: { code: 'OPS.MERGE_SUBJECT_MISMATCH', category: 'validation' },
  signalNotOpen: { code: 'OPS.SIGNAL_NOT_OPEN', category: 'conflict' },
  caseNotAssignedToActor: { code: 'OPS.CASE_NOT_ASSIGNED_TO_ACTOR', category: 'forbidden' },
  findingRequiresEvidence: { code: 'OPS.FINDING_REQUIRES_EVIDENCE', category: 'precondition' },
  detectorOnlyEvidence: { code: 'OPS.DETECTOR_ONLY_EVIDENCE', category: 'precondition' },
  practitionerAccountMissing: { code: 'OPS.PRACTITIONER_ACCOUNT_MISSING', category: 'precondition' },
  scopeNotLeastRestrictive: { code: 'OPS.SCOPE_NOT_LEAST_RESTRICTIVE', category: 'precondition' },
  interimScopeNotPermitted: { code: 'OPS.INTERIM_SCOPE_NOT_PERMITTED', category: 'precondition' },
  reasoningTooShort: { code: 'OPS.REASONING_TOO_SHORT', category: 'validation' },
  holdNotLinked: { code: 'OPS.HOLD_NOT_LINKED', category: 'precondition' },
  previewChecklistIncomplete: { code: 'OPS.PREVIEW_CHECKLIST_INCOMPLETE', category: 'precondition' },
  findingInApprovedAction: { code: 'OPS.FINDING_IN_APPROVED_ACTION', category: 'conflict' },
  caseHasOpenProposal: { code: 'OPS.CASE_HAS_OPEN_PROPOSAL', category: 'conflict' },
  linesNotHeldForCase: { code: 'OPS.LINES_NOT_HELD_FOR_CASE', category: 'precondition' },
  accountReviewRequired: { code: 'OPS.ACCOUNT_REVIEW_REQUIRED', category: 'precondition' },
  lockAlreadyOpen: { code: 'OPS.LOCK_ALREADY_OPEN', category: 'conflict' },
  automatedLockForbidden: { code: 'OPS.AUTOMATED_LOCK_FORBIDDEN', category: 'forbidden' },
  reviewerMustDiffer: { code: 'OPS.REVIEWER_MUST_DIFFER', category: 'forbidden' },
  recoveryIncomplete: { code: 'OPS.RECOVERY_INCOMPLETE', category: 'precondition' },
  protectedNotEligible: { code: 'OPS.PROTECTED_NOT_ELIGIBLE', category: 'precondition' },
  consentVersionStale: { code: 'OPS.CONSENT_VERSION_STALE', category: 'precondition' },
  personalCapAboveDefault: { code: 'OPS.PERSONAL_CAP_ABOVE_DEFAULT', category: 'validation' },
  capOverrideAboveDefault: { code: 'OPS.CAP_OVERRIDE_ABOVE_DEFAULT', category: 'validation' },
  notOptedIn: { code: 'OPS.NOT_OPTED_IN', category: 'precondition' },
  metricUnknown: { code: 'OPS.METRIC_UNKNOWN', category: 'validation' },
  parameterTypeInvalid: { code: 'OPS.PARAMETER_TYPE_INVALID', category: 'validation' },
  weakeningNoticeTooShort: { code: 'OPS.WEAKENING_NOTICE_TOO_SHORT', category: 'validation' },
  parameterNotSet: { code: 'OPS.PARAMETER_NOT_SET', category: 'precondition' },
  parameterNotPublic: { code: 'OPS.PARAMETER_NOT_PUBLIC', category: 'forbidden' },
  signerRoleMismatch: { code: 'OPS.SIGNER_ROLE_MISMATCH', category: 'forbidden' },
  notClaimable: { code: 'OPS.NOT_CLAIMABLE', category: 'precondition' },
  unknownTestName: { code: 'OPS.UNKNOWN_TEST_NAME', category: 'validation' },
  removalRequiresRule: { code: 'OPS.REMOVAL_REQUIRES_RULE', category: 'validation' },
  notFound: { code: 'OPS.NOT_FOUND', category: 'not_found' },
  conflict: { code: 'OPS.CONFLICT', category: 'conflict' },
  forbidden: { code: 'OPS.FORBIDDEN', category: 'forbidden' },
  validation: { code: 'OPS.VALIDATION', category: 'validation' },
  dependencyUnavailable: { code: 'OPS.DEPENDENCY_UNAVAILABLE', category: 'dependency' },
  invalidTransition: { code: 'OPS.TRANSITION_INVALID', category: 'conflict' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type OpsErrorName = keyof typeof OPS_ERRORS;

/** OPS.* codes raised by the database guards, mapped back to the table above (unknown OPS codes are conflicts). */
export function opsErrorFromDatabase(message: string): { code: ErrorCode; category: ErrorCategory; detail: string | null } | null {
  const m = /^(OPS|STANDING|PLATFORM)\.([A-Z][A-Z0-9_]*)(?::\s*(.*))?$/s.exec(message.trim());
  if (!m) return null;
  const code = `${m[1]}.${m[2]}` as ErrorCode;
  const known = Object.values(OPS_ERRORS).find((e) => e.code === code);
  const category: ErrorCategory = known?.category ?? (m[2]?.endsWith('_NOT_SET') || m[2] === 'PARAMETER_MISSING' ? 'precondition' : m[2] === 'FORBIDDEN' ? 'forbidden' : 'conflict');
  return { code, category, detail: m[3]?.trim() || null };
}
