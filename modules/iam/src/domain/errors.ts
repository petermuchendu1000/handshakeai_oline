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
  notFound: { code: 'IAM.NOT_FOUND', category: 'not_found' },
  codeInvalid: { code: 'IAM.CODE_INVALID', category: 'validation' },
  codeExpired: { code: 'IAM.CODE_EXPIRED', category: 'precondition' },
  sessionNotExtendable: { code: 'IAM.SESSION_NOT_EXTENDABLE', category: 'precondition' },
  reauthRequired: { code: 'IAM.REAUTH_REQUIRED', category: 'unauthenticated' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type IamErrorName = keyof typeof IAM_ERRORS;
