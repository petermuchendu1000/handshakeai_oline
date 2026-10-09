/**
 * Reason codes this module records on system-initiated or fixed decisions (seeded as draft codes in
 * 20261009260000; they count once 18's taxonomy version is published). Staff-chosen codes come from the page.
 */
export const OPS_REASON = {
  caseOpened: 'TS-CASE/opened',
  caseRestrictionOutcome: 'TS-CASE/restriction_outcome',
  caseNoAction: 'TS-CASE/no_action',
  accountWaiver: 'TS-CASE/account_request_would_prejudice',
  signalReopened: 'TS-SIGNAL/new_evidence',
  fraudAppealOverturned: 'FRAUD/appeal_overturned',
  fraudCorrection: 'FRAUD/correction',
  lockSelfReport: 'PROTECT/self_report',
  lockConfirmedTakeover: 'PROTECT/confirmed_takeover',
  lockReviewConfirmed: 'PROTECT/takeover_confirmed',
  lockReviewNoTakeover: 'PROTECT/no_takeover',
  lockRecovered: 'PROTECT/recovery_complete',
  commitOwner: 'COMMIT/owner_named',
  commitParameter: 'COMMIT/parameter_change',
  commitSignoff: 'COMMIT/signoff',
  commitGatePassed: 'COMMIT/gate_passed',
  commitAnnounce: 'COMMIT/announce',
  commitWithdrawAnnouncement: 'COMMIT/withdraw_announcement',
  commitRevokedByHolder: 'COMMIT/revoked_by_holder',
  commitMonitoringInput: 'COMMIT/monitoring_input_reclassified',
  welfareCapOverride: 'WELFARE/cap_override_lower',
} as const;

export const AUTO_REVOKE_REASON: Readonly<Record<string, string>> = {
  auto_revoked_test_failed: 'COMMIT/auto_revoked_test_failed',
  auto_revoked_staffing: 'COMMIT/auto_revoked_staffing',
  auto_revoked_parameter_missing: 'COMMIT/auto_revoked_parameter_missing',
};
