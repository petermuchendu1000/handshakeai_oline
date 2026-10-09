/**
 * Standing error codes (18 §5.1 "Errors" columns, §4.1 step 2). Guards return these through `fail(...)`; the UI
 * maps each to a catalogue message `errors.STANDING.<REASON>` (00 §11, §13). Kernel guards are `precondition`
 * (18 §4.1 step 2: counted as control-bypass attempts, Ops §0.10).
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

type Spec = { readonly code: ErrorCode; readonly category: ErrorCategory };

const p = (reason: string): Spec => ({ code: `STANDING.${reason}` as ErrorCode, category: 'precondition' });

export const STANDING_ERRORS = {
  // RecordDecision (kernel)
  unknownAction: p('UNKNOWN_ACTION'),
  actorKindNotAllowed: p('ACTOR_KIND_NOT_ALLOWED'),
  actorMismatch: p('ACTOR_MISMATCH'),
  reasonCodeNotCurrent: p('REASON_CODE_NOT_CURRENT'),
  reasonCodeFamilyMismatch: p('REASON_CODE_FAMILY_MISMATCH'),
  reasoningTooShort: p('REASONING_TOO_SHORT'),
  bannedWords: p('BANNED_WORDS'),
  standaloneReasonBanned: p('STANDALONE_REASON_BANNED'),
  evidenceRequired: p('EVIDENCE_REQUIRED'),
  evidenceInvalid: p('EVIDENCE_INVALID'),
  evidenceNotFound: p('EVIDENCE_NOT_FOUND'),
  evidenceDigestMismatch: p('EVIDENCE_DIGEST_MISMATCH'),
  redactionReasonRequired: p('REDACTION_REASON_REQUIRED'),
  reviewRouteRequired: p('REVIEW_ROUTE_REQUIRED'),
  secondApproverRequired: p('SECOND_APPROVER_REQUIRED'),
  secondApproverSameAsActor: p('SECOND_APPROVER_SAME_AS_ACTOR'),
  actorExcludedByConflict: p('ACTOR_EXCLUDED_BY_CONFLICT'),
  automatedActorNotAllowed: p('AUTOMATED_ACTOR_NOT_ALLOWED'),
  authorisingDrNotFound: p('AUTHORISING_DR_NOT_FOUND'),
  fieldQualificationRequired: p('FIELD_QUALIFICATION_REQUIRED'),
  snapshotRequired: p('SNAPSHOT_REQUIRED'),
  snapshotHashMismatch: p('SNAPSHOT_HASH_MISMATCH'),
  commitmentsRemoved: p('COMMITMENTS_REMOVED'),
  commitmentsInvalid: p('COMMITMENTS_INVALID'),
  reversalTargetInvalid: p('REVERSAL_TARGET_INVALID'),
  chainDaySealed: { code: 'STANDING.CHAIN_DAY_SEALED', category: 'conflict' },
  commandExecutionIdRequired: { code: 'STANDING.COMMAND_EXECUTION_ID_REQUIRED', category: 'validation' },
  /** The recorder could not tell which command is recording (no binding, no writer role). Fails closed. */
  kernelCommandUnbound: { code: 'STANDING.KERNEL_COMMAND_UNBOUND', category: 'internal' },
  kernelNotWired: { code: 'STANDING.KERNEL_NOT_WIRED', category: 'internal' },
  // AttachEvidence (kernel)
  fileNotFound: p('FILE_NOT_FOUND'),
  fileNotClean: p('FILE_NOT_CLEAN'),
  hashMismatch: p('HASH_MISMATCH'),
  descriptionRequired: p('DESCRIPTION_REQUIRED'),
  // OpenAccountReview / ImposeRestriction / LiftRestriction (kernel)
  reasonRequired: p('REASON_REQUIRED'),
  holdNotLinked: p('HOLD_NOT_LINKED'),
  restrictionRequiresEvidence: p('RESTRICTION_REQUIRES_EVIDENCE'),
  interimScopeNotPermitted: p('INTERIM_SCOPE_NOT_PERMITTED'),
  scopeNotAllowedForReason: p('SCOPE_NOT_ALLOWED_FOR_REASON'),
  leastRestrictiveNoteRequired: p('LEAST_RESTRICTIVE_NOTE_REQUIRED'),
  detectorOnlyEvidence: p('DETECTOR_ONLY_EVIDENCE'),
  supersedeMustNarrow: p('SUPERSEDE_MUST_NARROW'),
  restrictionNotActive: p('RESTRICTION_NOT_ACTIVE'),
  accountReviewNotOpen: p('ACCOUNT_REVIEW_NOT_OPEN'),
  // Own commands
  subjectNotReviewable: p('SUBJECT_NOT_REVIEWABLE'),
  appealAlreadyOpen: { code: 'STANDING.APPEAL_ALREADY_OPEN', category: 'conflict' },
  lateReasonRequired: { code: 'STANDING.LATE_REASON_REQUIRED', category: 'validation' },
  tooManyAttachments: { code: 'STANDING.TOO_MANY_ATTACHMENTS', category: 'validation' },
  fileTooLarge: { code: 'STANDING.FILE_TOO_LARGE', category: 'validation' },
  responseTooLong: { code: 'STANDING.RESPONSE_TOO_LONG', category: 'validation' },
  newEvidenceRequired: p('NEW_EVIDENCE_REQUIRED'),
  reviewLevelsExhausted: p('REVIEW_LEVELS_EXHAUSTED'),
  alreadyInReview: { code: 'STANDING.ALREADY_IN_REVIEW', category: 'conflict' },
  decisionAlreadyPublished: { code: 'STANDING.DECISION_ALREADY_PUBLISHED', category: 'conflict' },
  threadClosed: p('THREAD_CLOSED'),
  defaultReviewNotWithdrawable: p('DEFAULT_REVIEW_NOT_WITHDRAWABLE'),
  reviewerExcluded: p('REVIEWER_EXCLUDED'),
  noEligibleAppeal: { code: 'STANDING.NO_ELIGIBLE_APPEAL', category: 'not_found' },
  reviewerAtCapacity: p('REVIEWER_AT_CAPACITY'),
  extensionTooLong: { code: 'STANDING.EXTENSION_TOO_LONG', category: 'validation' },
  extensionPending: { code: 'STANDING.EXTENSION_PENDING', category: 'conflict' },
  noPendingExtension: p('NO_PENDING_EXTENSION'),
  decisionIncomplete: p('DECISION_INCOMPLETE'),
  remedySetInconsistent: p('REMEDY_SET_INCONSISTENT'),
  breachExplanationRequired: p('BREACH_EXPLANATION_REQUIRED'),
  notOriginTeam: { code: 'STANDING.NOT_ORIGIN_TEAM', category: 'forbidden' },
  alreadyDecided: { code: 'STANDING.ALREADY_DECIDED', category: 'conflict' },
  feedbackExists: { code: 'STANDING.FEEDBACK_EXISTS', category: 'conflict' },
  lintFailed: p('LINT_FAILED'),
  notFound: { code: 'STANDING.NOT_FOUND', category: 'not_found' },
  conflict: { code: 'STANDING.CONFLICT', category: 'conflict' },
  // Chain
  chainDayNotEnded: p('CHAIN_DAY_NOT_ENDED'),
  previousDayNotSealed: p('PREVIOUS_DAY_NOT_SEALED'),
  chainDayNotSealed: p('CHAIN_DAY_NOT_SEALED'),
  anchorUnavailable: { code: 'STANDING.ANCHOR_UNAVAILABLE', category: 'dependency' },
} as const satisfies Record<string, Spec>;

export type StandingErrorName = keyof typeof STANDING_ERRORS;

const BY_CODE: ReadonlyMap<string, Spec> = new Map(Object.values(STANDING_ERRORS).map((s) => [s.code, s]));

/** The documented spec for a code, or null when the code is not in the table. */
export function standingErrorSpec(code: string): Spec | null {
  return BY_CODE.get(code) ?? null;
}

/**
 * Parses a kernel SQL failure into a documented error: `standing.fail` raises `STANDING.<REASON>[: detail]`; the
 * platform kernel raises `PLATFORM.<REASON>: …` (clocks, files) or bare `NOT_FOUND:` / `CONFLICT:`. Returns null for
 * anything else (a bug: the caller rethrows).
 */
export function parseKernelFailure(message: string): { spec: Spec; detail: string | null } | null {
  const m = /^([A-Z]+\.[A-Z][A-Z0-9_]*)(?::\s?(.*))?$/s.exec(message);
  if (m?.[1] && /^(STANDING|PLATFORM|OPS|PAY|IAM)\./.test(m[1])) {
    const spec = standingErrorSpec(m[1]) ?? { code: m[1] as ErrorCode, category: m[1].endsWith('FORBIDDEN') ? ('forbidden' as const) : ('precondition' as const) };
    return { spec, detail: m[2] ?? null };
  }
  const bare = /^(NOT_FOUND|CONFLICT):\s?(.*)$/s.exec(message);
  if (bare) return { spec: bare[1] === 'NOT_FOUND' ? STANDING_ERRORS.notFound : STANDING_ERRORS.conflict, detail: bare[2] ?? null };
  return null;
}
