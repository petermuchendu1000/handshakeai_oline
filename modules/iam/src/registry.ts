/**
 * IAM's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/iam` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { ApplyProtectiveLock, RecordProtectiveLockRequirements, RecordSecurityEvent, ReleaseProtectiveLock, SetAccessLimited } from './commands/account-state';
import {
  CancelAccountDeletion,
  CompleteAccountDeletion,
  ConfirmAccountErasures,
  ExecuteAccountDeletion,
  ExecuteAccountDeletions,
  ReevaluateAccountClosure,
  ReevaluateAccountClosures,
  ScheduleAccountDeletion,
} from './commands/account-closure';
import { AddContactPoint } from './commands/add-contact-point';
import { AuthenticateApiKey, CreateApiKey, ExpireApiKeys, RevokeApiKey, RotateApiKey } from './commands/api-keys';
import {
  AcceptLabInvitation,
  ChangeLabMemberRole,
  ExpireGuestMemberships,
  ExpireLabInvitations,
  InviteLabMember,
  ReinstateLabMember,
  RemoveLabMember,
  ResendLabInvitation,
  RevokeLabInvitation,
  SetLabAccessPolicy,
  SuspendLabMember,
} from './commands/lab-members';
import { ConfigureSso, DisableSso, SetSsoEnforcement, SubmitSsoConnection, VerifySsoDomain } from './commands/lab-sso';
import { CompleteSignIn } from './commands/complete-sign-in';
import {
  DownloadDataExport,
  ExpireDataExportLinks,
  MarkDataExportFailed,
  MarkDataExportReady,
  RegisterDataExportFile,
  RequestDataExport,
  StartDataExport,
} from './commands/data-export';
import { DeclareConflict, EndConflictDeclaration } from './commands/declare-conflict';
import { MarkContactPointBouncing } from './commands/mark-contact-point-bouncing';
import { ProvisionLabOrgAccess } from './commands/provision-lab-org-access';
import { PurgeEphemeral } from './commands/purge-ephemeral';
import { RemoveContactPoint } from './commands/remove-contact-point';
import {
  ApproveStaffAccessSecond,
  ConfirmAccessReviewItem,
  CreateStaffMember,
  DenyStaffAccess,
  ExpireAccessRequests,
  GrantStaffAccess,
  InvokeBreakGlass,
  LapseUnconfirmedReviewItems,
  OffboardStaffMember,
  OpenQuarterlyAccessReview,
  RequestStaffAccess,
  RevokeAccessReviewItem,
  RevokeStaffAccess,
  WithdrawStaffAccessRequest,
} from './commands/staff-access';
import { CountContactCodeAttempt, VerifyContactPoint } from './commands/verify-contact-point';
import { EnrollMfaFactor } from './commands/enroll-mfa-factor';
import { CountRecoveryCodeAttempt, RegenerateRecoveryCodes, RemoveMfaFactor, ResetMfaForUser, UseRecoveryCode } from './commands/mfa';
import { ReportUnrecognisedSignIn } from './commands/report-unrecognised-sign-in';
import { SelectLabOrg } from './commands/select-lab-org';
import { ExpireGrants } from './commands/expire-grants';
import { ExtendSession } from './commands/extend-session';
import { RecordActorKindHeld } from './commands/record-actor-kind-held';
import { RecordAuthEmailSent } from './commands/record-auth-email-sent';
import { RequestSignIn } from './commands/request-sign-in';
import { RevokeOtherSessions } from './commands/revoke-other-sessions';
import { RevokeSession } from './commands/revoke-session';
import { findUserByContactHashQuery } from './queries/find-user-by-contact-hash';
import { getActorContext } from './queries/get-actor-context';
import { getContactEmailHash } from './queries/get-contact-email-hash';
import { getContactPointConsents } from './queries/get-contact-point-consents';
import { getDeliveryAddress } from './queries/get-delivery-address';
import { getGatedRouteContext } from './queries/get-gated-route-context';
import { checkPermission } from './queries/check-permission';
import { getMfaStatus } from './queries/get-mfa-status';
import { getSessionExpiry } from './queries/get-session-expiry';
import { getReportingLine } from './queries/get-reporting-line';
import { getSignInStatus } from './queries/get-sign-in-status';
import { listDeclaredConflictsQuery } from './queries/list-declared-conflicts';
import { listEligibleStaffQuery } from './queries/list-eligible-staff';
import { listLabMembersQuery } from './queries/list-lab-members';
import { listSessions } from './queries/list-sessions';
import { listStaffGrants } from './queries/list-staff-grants';
import { listStaffWithRoleQuery } from './queries/list-staff-with-role';
import { requireRecentMfa } from './queries/require-recent-mfa';
import {
  getAccountClosureStatus,
  getDataExportStatus,
  getPrivacyOverview,
  getRecoveryStatus,
  getSecurityEvents,
  listContactPoints,
  listOwnConflictDeclarations,
} from './queries/account-and-privacy';
import { exportPractitionerData, getAccessReview, getRolesMatrix, listAccessRequests } from './queries/staff-access-views';
import { getLabAccessSettings, listApiKeysQuery, listStaffWithTenantAccess, listTenantsWithoutAdmin } from './queries/lab-access-views';

export const commands: readonly AnyCommandDefinition[] = [
  RequestSignIn,
  CompleteSignIn,
  SelectLabOrg,
  // Two-step sign-in (S-04, E-50; 10 §4.2)
  EnrollMfaFactor,
  RemoveMfaFactor,
  UseRecoveryCode,
  CountRecoveryCodeAttempt,
  RegenerateRecoveryCodes,
  ResetMfaForUser,
  RevokeSession,
  RevokeOtherSessions,
  ReportUnrecognisedSignIn,
  ExtendSession,
  RecordAuthEmailSent,
  RecordActorKindHeld,
  ExpireGrants,
  // Contact points (E-09, E-50; 10 §3.2, §4.9)
  AddContactPoint,
  VerifyContactPoint,
  CountContactCodeAttempt,
  RemoveContactPoint,
  MarkContactPointBouncing,
  // Account state reflected from other modules (10 §4.11, §5.4)
  SetAccessLimited,
  ApplyProtectiveLock,
  RecordProtectiveLockRequirements,
  ReleaseProtectiveLock,
  RecordSecurityEvent,
  ProvisionLabOrgAccess,
  // Declared conflicts (10 §5.1; 35 R-085)
  DeclareConflict,
  EndConflictDeclaration,
  // Staff access (A-29; 10 §3.7–§3.9, §4.5)
  CreateStaffMember,
  OffboardStaffMember,
  RequestStaffAccess,
  WithdrawStaffAccessRequest,
  GrantStaffAccess,
  ApproveStaffAccessSecond,
  DenyStaffAccess,
  RevokeStaffAccess,
  InvokeBreakGlass,
  OpenQuarterlyAccessReview,
  ConfirmAccessReviewItem,
  RevokeAccessReviewItem,
  LapseUnconfirmedReviewItems,
  ExpireAccessRequests,
  // Account closure and deletion (E-51; C5, C15)
  ScheduleAccountDeletion,
  CancelAccountDeletion,
  ReevaluateAccountClosure,
  ReevaluateAccountClosures,
  ExecuteAccountDeletion,
  ExecuteAccountDeletions,
  CompleteAccountDeletion,
  ConfirmAccountErasures,
  // Data export (E-49; C15)
  RequestDataExport,
  StartDataExport,
  RegisterDataExportFile,
  MarkDataExportReady,
  MarkDataExportFailed,
  DownloadDataExport,
  ExpireDataExportLinks,
  // Lab memberships and invitations (L-21, L-03, S-05)
  InviteLabMember,
  ResendLabInvitation,
  RevokeLabInvitation,
  AcceptLabInvitation,
  ChangeLabMemberRole,
  SuspendLabMember,
  ReinstateLabMember,
  RemoveLabMember,
  SetLabAccessPolicy,
  ExpireLabInvitations,
  ExpireGuestMemberships,
  // Lab SSO (L-21, v1 behind iam.lab_sso)
  ConfigureSso,
  SubmitSsoConnection,
  VerifySsoDomain,
  SetSsoEnforcement,
  DisableSso,
  // Lab API keys (L-17, v1 behind iam.lab_api)
  CreateApiKey,
  RotateApiKey,
  RevokeApiKey,
  AuthenticateApiKey,
  ExpireApiKeys,
  // Housekeeping
  PurgeEphemeral,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getActorContext,
  checkPermission,
  getSignInStatus,
  getGatedRouteContext,
  getMfaStatus,
  listSessions,
  getSessionExpiry,
  listStaffGrants,
  // Cross-module system queries (10 §5.2): the answers 22, 24, 18, 19, 14 and 12 fail closed without.
  getDeliveryAddress,
  getContactPointConsents,
  getContactEmailHash,
  findUserByContactHashQuery,
  listEligibleStaffQuery,
  listStaffWithRoleQuery,
  listLabMembersQuery,
  getReportingLine,
  listDeclaredConflictsQuery,
  requireRecentMfa,
  // Page queries of the rest of module 10 (E-09, E-49, E-50, E-51, E-55, A-29, L-21)
  listContactPoints,
  getDataExportStatus,
  getAccountClosureStatus,
  getPrivacyOverview,
  getSecurityEvents,
  listOwnConflictDeclarations,
  listAccessRequests,
  getAccessReview,
  getRecoveryStatus,
  getRolesMatrix,
  exportPractitionerData,
  // L-17 and L-21
  listApiKeysQuery,
  getLabAccessSettings,
  listStaffWithTenantAccess,
  listTenantsWithoutAdmin,
] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, providerJobs, workflows, type IamWorkflowName, type JobDeclaration } from './jobs';
export {
  AcceptLabInvitation,
  AddContactPoint,
  ApplyProtectiveLock,
  AuthenticateApiKey,
  ChangeLabMemberRole,
  ConfigureSso,
  CreateApiKey,
  DisableSso,
  ExpireApiKeys,
  ExpireGuestMemberships,
  ExpireLabInvitations,
  InviteLabMember,
  ReinstateLabMember,
  RemoveLabMember,
  ResendLabInvitation,
  RevokeApiKey,
  RevokeLabInvitation,
  RotateApiKey,
  SetLabAccessPolicy,
  SetSsoEnforcement,
  SubmitSsoConnection,
  SuspendLabMember,
  VerifySsoDomain,
  ApproveStaffAccessSecond,
  CancelAccountDeletion,
  CompleteAccountDeletion,
  CompleteSignIn,
  ConfirmAccessReviewItem,
  ConfirmAccountErasures,
  CountContactCodeAttempt,
  CountRecoveryCodeAttempt,
  CreateStaffMember,
  DeclareConflict,
  DenyStaffAccess,
  DownloadDataExport,
  EndConflictDeclaration,
  EnrollMfaFactor,
  ExecuteAccountDeletion,
  ExecuteAccountDeletions,
  ExpireAccessRequests,
  ExpireDataExportLinks,
  ExpireGrants,
  ExtendSession,
  GrantStaffAccess,
  InvokeBreakGlass,
  LapseUnconfirmedReviewItems,
  MarkContactPointBouncing,
  MarkDataExportFailed,
  MarkDataExportReady,
  OffboardStaffMember,
  OpenQuarterlyAccessReview,
  ProvisionLabOrgAccess,
  PurgeEphemeral,
  RecordActorKindHeld,
  RecordAuthEmailSent,
  RecordProtectiveLockRequirements,
  RecordSecurityEvent,
  ReevaluateAccountClosure,
  ReevaluateAccountClosures,
  RegenerateRecoveryCodes,
  RegisterDataExportFile,
  ReleaseProtectiveLock,
  RemoveContactPoint,
  RemoveMfaFactor,
  ReportUnrecognisedSignIn,
  RequestDataExport,
  RequestSignIn,
  RequestStaffAccess,
  RevokeAccessReviewItem,
  RevokeOtherSessions,
  RevokeSession,
  RevokeStaffAccess,
  ResetMfaForUser,
  ScheduleAccountDeletion,
  SelectLabOrg,
  SetAccessLimited,
  StartDataExport,
  UseRecoveryCode,
  VerifyContactPoint,
  WithdrawStaffAccessRequest,
};
export {
  CheckPermission,
  FindUserByContactHash,
  GetActorContext,
  GetContactEmailHash,
  GetContactPointConsents,
  GetDeliveryAddress,
  GetGatedRouteContext,
  GetMfaStatus,
  GetReportingLine,
  GetSessionExpiry,
  GetSignInStatus,
  ListDeclaredConflicts,
  ListEligibleStaff,
  ListLabMembers,
  ListSessions,
  ListStaffGrants,
  ListStaffWithRole,
  RequireRecentMfa,
  ExportPractitionerData,
  GetAccessReview,
  GetAccountClosureStatus,
  GetDataExportStatus,
  GetPrivacyOverview,
  GetRecoveryStatus,
  GetRolesMatrix,
  GetSecurityEvents,
  ListAccessRequests,
  ListApiKeys,
  ListContactPoints,
  ListOwnConflictDeclarations,
  ListStaffWithTenantAccess,
  ListTenantsWithoutAdmin,
  GetLabAccessSettings,
} from '@pantheons/contracts/iam';
