/**
 * Delivery error codes (21 §5.1 "Errors" column plus the database guard codes). Commands return these through
 * `fail(...)`; pages render `errors.<CODE>` from the catalogue (00 §11).
 */
import type { ErrorCategory, ErrorCode } from '@pantheons/kernel';

export const DELIVERY_ERRORS = {
  notFound: { code: 'DELIVERY.NOT_FOUND', category: 'not_found' },
  invalidDestination: { code: 'DELIVERY.INVALID_DESTINATION', category: 'validation' },
  schemaNotPublished: { code: 'DELIVERY.SCHEMA_NOT_PUBLISHED', category: 'precondition' },
  mfaRequired: { code: 'DELIVERY.MFA_REQUIRED', category: 'precondition' },
  samePerson: { code: 'DELIVERY.SAME_PERSON', category: 'forbidden' },
  destinationInUse: { code: 'DELIVERY.DESTINATION_IN_USE', category: 'precondition' },
  schemaPiiField: { code: 'DELIVERY.SCHEMA_PII_FIELD', category: 'validation' },
  reasonRequired: { code: 'DELIVERY.REASON_REQUIRED', category: 'validation' },
  destinationNotVerified: { code: 'DELIVERY.DESTINATION_NOT_VERIFIED', category: 'precondition' },
  preparationInProgress: { code: 'DELIVERY.PREPARATION_IN_PROGRESS', category: 'conflict' },
  nothingToDeliver: { code: 'DELIVERY.NOTHING_TO_DELIVER', category: 'precondition' },
  criterionUnmeasurable: { code: 'DELIVERY.CRITERION_UNMEASURABLE', category: 'precondition' },
  datasheetSourceUnavailable: { code: 'DELIVERY.DATASHEET_SOURCE_UNAVAILABLE', category: 'dependency' },
  manifestUnsigned: { code: 'DELIVERY.MANIFEST_UNSIGNED', category: 'precondition' },
  criteriaIncomplete: { code: 'DELIVERY.CRITERIA_INCOMPLETE', category: 'precondition' },
  restrictedRequiresLabKey: { code: 'DELIVERY.RESTRICTED_REQUIRES_LAB_KEY', category: 'precondition' },
  alreadyReleased: { code: 'DELIVERY.ALREADY_RELEASED', category: 'conflict' },
  destinationFailed: { code: 'DELIVERY.DESTINATION_FAILED', category: 'dependency' },
  retentionExpired: { code: 'DELIVERY.RETENTION_EXPIRED', category: 'precondition' },
  mobileDownloadDisabled: { code: 'DELIVERY.MOBILE_DOWNLOAD_DISABLED', category: 'precondition' },
  reauthRequired: { code: 'DELIVERY.REAUTH_REQUIRED', category: 'precondition' },
  notDelivered: { code: 'DELIVERY.NOT_DELIVERED', category: 'precondition' },
  alreadyDecided: { code: 'DELIVERY.ALREADY_DECIDED', category: 'conflict' },
  reworkBasisRequired: { code: 'DELIVERY.REWORK_BASIS_REQUIRED', category: 'validation' },
  agreementPending: { code: 'DELIVERY.AGREEMENT_PENDING', category: 'precondition' },
  schemaValidationFailed: { code: 'DELIVERY.SCHEMA_VALIDATION_FAILED', category: 'validation' },
  storageQuota: { code: 'DELIVERY.STORAGE_QUOTA', category: 'precondition' },
  invalidTransition: { code: 'DELIVERY.INVALID_TRANSITION', category: 'conflict' },
  portUnwired: { code: 'DELIVERY.PORT_UNWIRED', category: 'dependency' },
  featureOff: { code: 'DELIVERY.FEATURE_OFF', category: 'precondition' },
} as const satisfies Record<string, { code: ErrorCode; category: ErrorCategory }>;

export type DeliveryErrorName = keyof typeof DELIVERY_ERRORS;
