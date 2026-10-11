/**
 * IAM error codes (10 §5.1 "Errors" column). Commands return these through `fail(...)`; the UI maps each to a
 * catalogue message `errors.IAM.<REASON>` (00 §11, §13).
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const IAM_ERRORS = {
  rateLimited: { code: 'IAM.RATE_LIMITED', category: 'rate_limited' },
  invalidEmail: { code: 'IAM.INVALID_EMAIL', category: 'validation' },
  hostNotAllowed: { code: 'IAM.HOST_NOT_ALLOWED', category: 'forbidden' },
  accountLocked: { code: 'IAM.ACCOUNT_LOCKED', category: 'precondition' },
  mfaNotVerified: { code: 'IAM.MFA_NOT_VERIFIED', category: 'precondition' },
  /** Removing the last factor of an account whose policy requires two-step sign-in (10 §5.1 `RemoveMfaFactor`). */
  mfaRequiredByPolicy: { code: 'IAM.MFA_REQUIRED_BY_POLICY', category: 'precondition' },
  notFound: { code: 'IAM.NOT_FOUND', category: 'not_found' },
  codeInvalid: { code: 'IAM.CODE_INVALID', category: 'validation' },
  codeExpired: { code: 'IAM.CODE_EXPIRED', category: 'precondition' },
  sessionNotExtendable: { code: 'IAM.SESSION_NOT_EXTENDABLE', category: 'precondition' },
  reauthRequired: { code: 'IAM.REAUTH_REQUIRED', category: 'unauthenticated' },

  // Contact points (E-09, E-50; 10 §3.2, §5.1)
  contactPointInUse: { code: 'IAM.CONTACT_POINT_IN_USE', category: 'conflict' },
  voipNotAccepted: { code: 'IAM.VOIP_NOT_ACCEPTED', category: 'validation' },
  lastEmail: { code: 'IAM.LAST_EMAIL', category: 'precondition' },
  phoneNotAvailable: { code: 'IAM.PHONE_VERIFICATION_NOT_AVAILABLE', category: 'precondition' },
  invalidPhone: { code: 'IAM.INVALID_PHONE', category: 'validation' },

  // Staff access (A-29; 10 §4.5, §5.1)
  grantTooLong: { code: 'IAM.GRANT_TOO_LONG', category: 'validation' },
  scopeTooBroad: { code: 'IAM.SCOPE_TOO_BROAD', category: 'validation' },
  selfGrant: { code: 'IAM.SELF_GRANT', category: 'precondition' },
  sameApprover: { code: 'IAM.SAME_APPROVER', category: 'precondition' },
  widenNotAllowed: { code: 'IAM.WIDEN_NOT_ALLOWED', category: 'validation' },
  notActive: { code: 'IAM.NOT_ACTIVE', category: 'precondition' },
  selfAction: { code: 'IAM.SELF_ACTION', category: 'precondition' },
  alreadyStaff: { code: 'IAM.ALREADY_STAFF', category: 'conflict' },
  breakGlassNotAllowed: { code: 'IAM.BREAK_GLASS_NOT_ALLOWED', category: 'precondition' },
  invalidState: { code: 'IAM.INVALID_STATE', category: 'conflict' },

  // Lab memberships and invitations (L-21, S-05, L-03)
  alreadyMember: { code: 'IAM.ALREADY_MEMBER', category: 'conflict' },
  guestExpiryRequired: { code: 'IAM.GUEST_EXPIRY_REQUIRED', category: 'validation' },
  lastAdmin: { code: 'IAM.LAST_ADMIN', category: 'precondition' },
  sendLimit: { code: 'IAM.SEND_LIMIT', category: 'rate_limited' },
  inviteExpired: { code: 'IAM.INVITE_EXPIRED', category: 'precondition' },
  inviteEmailMismatch: { code: 'IAM.INVITE_EMAIL_MISMATCH', category: 'forbidden' },
  notAMember: { code: 'IAM.NOT_A_MEMBER', category: 'not_found' },
  roleNotLabRole: { code: 'IAM.ROLE_NOT_LAB_ROLE', category: 'validation' },

  // Lab SSO (L-21; 10 §3.6)
  ssoNotAvailable: { code: 'IAM.SSO_NOT_AVAILABLE', category: 'precondition' },
  ssoRequired: { code: 'IAM.SSO_REQUIRED', category: 'precondition' },
  ssoUntested: { code: 'IAM.SSO_UNTESTED', category: 'precondition' },
  domainClaimed: { code: 'IAM.DOMAIN_CLAIMED', category: 'conflict' },
  metadataInvalid: { code: 'IAM.METADATA_INVALID', category: 'validation' },
  dnsNotFound: { code: 'IAM.DNS_NOT_FOUND', category: 'precondition' },

  // Lab API keys (L-17; 10 §3.10)
  apiNotAvailable: { code: 'IAM.API_NOT_AVAILABLE', category: 'precondition' },
  expiryRequired: { code: 'IAM.EXPIRY_REQUIRED', category: 'validation' },
  expiryTooLong: { code: 'IAM.EXPIRY_TOO_LONG', category: 'validation' },

  // Account closure and data export (E-49, E-51; C5, C15)
  confirmationMismatch: { code: 'IAM.CONFIRMATION_MISMATCH', category: 'validation' },
  closureBlockedPayOwed: { code: 'IAM.CLOSURE_BLOCKED_PAY_OWED', category: 'precondition' },
  exportInProgress: { code: 'IAM.EXPORT_IN_PROGRESS', category: 'conflict' },
  linkExpired: { code: 'IAM.LINK_EXPIRED', category: 'precondition' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type IamErrorName = keyof typeof IAM_ERRORS;
