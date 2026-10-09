/** SUPPORT.* errors (24 §5.1). Categories follow 00 §11. */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

interface E {
  readonly code: ErrorCode;
  readonly category: ErrorCategory;
}
const e = (code: string, category: ErrorCategory): E => ({ code: `SUPPORT.${code}`, category });

export const SUPPORT_ERRORS = {
  routeNotAvailable: e('ROUTE_NOT_AVAILABLE', 'precondition'),
  routeRetired: e('ROUTE_RETIRED', 'precondition'),
  priorityRequired: e('PRIORITY_REQUIRED', 'validation'),
  linkNotVisible: e('LINK_NOT_VISIBLE', 'not_found'),
  linkKindForbiddenForLab: e('LINK_KIND_FORBIDDEN_FOR_LAB', 'precondition'),
  attachmentNotClean: e('ATTACHMENT_NOT_CLEAN', 'precondition'),
  tooManyOpenTickets: e('TOO_MANY_OPEN_TICKETS', 'rate_limited'),
  captchaFailed: e('CAPTCHA_FAILED', 'validation'),
  rateLimited: e('RATE_LIMITED', 'rate_limited'),
  invalidState: e('INVALID_STATE', 'conflict'),
  selfHandling: e('SELF_HANDLING', 'forbidden'),
  aiDisabled: e('AI_DISABLED', 'precondition'),
  aiNotAllowedForRoute: e('AI_NOT_ALLOWED_FOR_ROUTE', 'precondition'),
  aiDailyLimit: e('AI_DAILY_LIMIT', 'rate_limited'),
  aiUnavailable: e('AI_UNAVAILABLE', 'dependency'),
  alreadyRecorded: e('ALREADY_RECORDED', 'conflict'),
  assigneeOutOfScope: e('ASSIGNEE_OUT_OF_SCOPE', 'precondition'),
  assigneeExcluded: e('ASSIGNEE_EXCLUDED', 'precondition'),
  routeAudienceMismatch: e('ROUTE_AUDIENCE_MISMATCH', 'precondition'),
  notALabTicket: e('NOT_A_LAB_TICKET', 'precondition'),
  escalationTargetNotAllowed: e('ESCALATION_TARGET_NOT_ALLOWED', 'precondition'),
  resolutionNeedsReply: e('RESOLUTION_NEEDS_REPLY', 'precondition'),
  reopenWindowClosed: e('REOPEN_WINDOW_CLOSED', 'precondition'),
  alreadyRated: e('ALREADY_RATED', 'conflict'),
  revealNotAllowed: e('REVEAL_NOT_ALLOWED', 'forbidden'),
  noTaggedTickets: e('NO_TAGGED_TICKETS', 'precondition'),
  accountTeamExists: e('ACCOUNT_TEAM_EXISTS', 'conflict'),
  openTicketsBlockArchive: e('OPEN_TICKETS_BLOCK_ARCHIVE', 'precondition'),
  memberGrantMissing: e('MEMBER_GRANT_MISSING', 'precondition'),
  practitionerNameNeedsConsent: e('PRACTITIONER_NAME_NEEDS_CONSENT', 'precondition'),
  deputyRequired: e('DEPUTY_REQUIRED', 'precondition'),
  sharedChannelAckRequired: e('SHARED_CHANNEL_ACK_REQUIRED', 'validation'),
  advocateGrantMissing: e('ADVOCATE_GRANT_MISSING', 'precondition'),
  advocateExcluded: e('ADVOCATE_EXCLUDED', 'precondition'),
  privacyCodeInvalid: e('PRIVACY_CODE_INVALID', 'validation'),
  privacyIdentityUnverified: e('PRIVACY_IDENTITY_UNVERIFIED', 'precondition'),
  privacyExtensionTooLate: e('PRIVACY_EXTENSION_TOO_LATE', 'precondition'),
  privacyFulfilmentIncomplete: e('PRIVACY_FULFILMENT_INCOMPLETE', 'precondition'),
  secondApproverRequired: e('SECOND_APPROVER_REQUIRED', 'precondition'),
  notFound: e('NOT_FOUND', 'not_found'),
  stale: e('STALE', 'conflict'),
  dependencyUnavailable: e('DEPENDENCY_UNAVAILABLE', 'dependency'),
  parameterNotSet: e('PARAMETER_NOT_SET', 'internal'),
} as const satisfies Record<string, E>;
