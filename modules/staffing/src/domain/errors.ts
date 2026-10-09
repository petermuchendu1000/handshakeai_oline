/**
 * Staffing error codes (14 §5.1 "Errors" column, plus the guard codes the staffing migrations raise). Commands
 * return these through `fail(...)`; the UI renders the catalogue text `errors.STAFFING.<REASON>` (00 §11, §13).
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const STAFFING_ERRORS = {
  notFound: { code: 'STAFFING.NOT_FOUND', category: 'not_found' },
  conflict: { code: 'STAFFING.CONFLICT', category: 'conflict' },
  invalidTransition: { code: 'STAFFING.INVALID_TRANSITION', category: 'conflict' },
  validation: { code: 'STAFFING.VALIDATION', category: 'validation' },
  forbidden: { code: 'STAFFING.FORBIDDEN', category: 'forbidden' },
  rateLimited: { code: 'STAFFING.RATE_LIMITED', category: 'rate_limited' },
  dependency: { code: 'STAFFING.DEPENDENCY_UNAVAILABLE', category: 'dependency' },
  // Panels and intake (C7)
  panelExists: { code: 'STAFFING.PANEL_EXISTS', category: 'conflict' },
  forecastNotCurrent: { code: 'STAFFING.FORECAST_NOT_CURRENT', category: 'precondition' },
  secondApproverRequired: { code: 'STAFFING.SECOND_APPROVER_REQUIRED', category: 'precondition' },
  idleOverrideReasonRequired: { code: 'STAFFING.IDLE_OVERRIDE_REASON_REQUIRED', category: 'precondition' },
  publishedWaitShorter: { code: 'STAFFING.PUBLISHED_WAIT_SHORTER_THAN_COMPUTED', category: 'precondition' },
  alreadySubscribed: { code: 'STAFFING.ALREADY_SUBSCRIBED', category: 'conflict' },
  tokenInvalid: { code: 'STAFFING.TOKEN_INVALID', category: 'precondition' },
  botCheckFailed: { code: 'STAFFING.BOT_CHECK_FAILED', category: 'validation' },
  // Panel specs and matching (C20)
  specMustNotOnListing: { code: 'STAFFING.SPEC_MUST_NOT_ON_LISTING', category: 'precondition' },
  specNeedsField: { code: 'STAFFING.SPEC_NEEDS_FIELD', category: 'precondition' },
  specImmutable: { code: 'STAFFING.SPEC_IMMUTABLE', category: 'conflict' },
  forbiddenFactor: { code: 'STAFFING.FORBIDDEN_FACTOR', category: 'validation' },
  featuresStale: { code: 'STAFFING.FEATURES_STALE', category: 'precondition' },
  engagementNotOpen: { code: 'STAFFING.ENGAGEMENT_NOT_OPEN', category: 'precondition' },
  runInProgress: { code: 'STAFFING.RUN_IN_PROGRESS', category: 'conflict' },
  // Offers (C3, C9, C13, C17)
  placesExceeded: { code: 'STAFFING.PLACES_EXCEEDED', category: 'precondition' },
  sectorLabelRequired: { code: 'STAFFING.SECTOR_LABEL_REQUIRED', category: 'validation' },
  rateBelowRateCard: { code: 'STAFFING.RATE_BELOW_RATE_CARD', category: 'precondition' },
  noticeBelowMinimum: { code: 'STAFFING.NOTICE_BELOW_MINIMUM', category: 'precondition' },
  monitoringNotOnListing: { code: 'STAFFING.MONITORING_NOT_ON_LISTING', category: 'precondition' },
  skipReasonRequired: { code: 'STAFFING.SKIP_REASON_REQUIRED', category: 'precondition' },
  belowMinimumReasonRequired: { code: 'STAFFING.BELOW_MINIMUM_REASON_REQUIRED', category: 'precondition' },
  revisionWorsensTerms: { code: 'STAFFING.REVISION_WORSENS_TERMS', category: 'precondition' },
  offerClosed: { code: 'STAFFING.OFFER_CLOSED', category: 'precondition' },
  noLongerEligible: { code: 'STAFFING.NO_LONGER_ELIGIBLE', category: 'precondition' },
  staleRevision: { code: 'STAFFING.STALE_REVISION', category: 'conflict' },
  // Signatures (C19)
  documentChanged: { code: 'STAFFING.DOCUMENT_CHANGED', category: 'precondition' },
  nameMismatch: { code: 'STAFFING.NAME_MISMATCH', category: 'validation' },
  // Placements (C3)
  engagementClosed: { code: 'STAFFING.ENGAGEMENT_CLOSED', category: 'precondition' },
  rateDecreaseForbidden: { code: 'STAFFING.RATE_DECREASE_FORBIDDEN', category: 'precondition' },
  endDateEarlier: { code: 'STAFFING.END_DATE_EARLIER', category: 'precondition' },
  // Endings (C2, C4)
  windDownUnavailable: { code: 'STAFFING.WIND_DOWN_UNAVAILABLE', category: 'dependency' },
  previewChecklistFailed: { code: 'STAFFING.PREVIEW_CHECKLIST_FAILED', category: 'precondition' },
  evidenceRequired: { code: 'STAFFING.EVIDENCE_REQUIRED', category: 'precondition' },
  secondApproverConflict: { code: 'STAFFING.SECOND_APPROVER_CONFLICT', category: 'forbidden' },
  amendmentWorsensTerms: { code: 'STAFFING.AMENDMENT_WORSENS_TERMS', category: 'precondition' },
  practitionerAgreementRequired: { code: 'STAFFING.PRACTITIONER_AGREEMENT_REQUIRED', category: 'precondition' },
  accountReviewUnavailable: { code: 'STAFFING.ACCOUNT_REVIEW_UNAVAILABLE', category: 'dependency' },
  // Referrals (C7, v1)
  referralTargetHasNoWork: { code: 'STAFFING.REFERRAL_TARGET_HAS_NO_WORK', category: 'precondition' },
  referrerNotEligible: { code: 'STAFFING.REFERRER_NOT_ELIGIBLE', category: 'precondition' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type StaffingErrorName = keyof typeof STAFFING_ERRORS;

/** Every documented code, for the catalogue test and the descriptors' `errors` lists. */
export const STAFFING_ERROR_CODES: readonly ErrorCode[] = Object.values(STAFFING_ERRORS).map((e) => e.code);

/**
 * The guard codes the staffing triggers raise (`raise exception 'STAFFING.X: …'`), mapped back to the
 * documented error so a database refusal reads exactly like the domain refusal it backs up.
 */
export function errorFromDatabaseMessage(message: string): (typeof STAFFING_ERRORS)[StaffingErrorName] | null {
  const m = /^(STAFFING\.[A-Z_]+)/.exec(message);
  if (!m) return null;
  const code = m[1];
  for (const e of Object.values(STAFFING_ERRORS)) if (e.code === code) return e;
  return { code: code as ErrorCode, category: 'precondition' } as never;
}
