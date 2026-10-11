/**
 * @pantheons/iam: module 10. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/iam, never this package.
 *
 * What the composition root wires:
 *   commands       every command definition, run through `executeCommand` inside `db.withActor`
 *   queries        every query implementation, registered in the kernel QueryRegistry
 *   subscribers    `subscribe(...)` registrations for platform.deliver_event
 *   jobs           schedules and the command each job runs as `systemActor(jobName)`
 *   flows          application services the Server Actions and route handlers call
 *   adapters       the provider ports implemented in infra/
 */
import 'server-only';
export { manifest } from './manifest';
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
  commands,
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
  jobs,
  providerJobs,
  workflows,
  LapseUnconfirmedReviewItems,
  MarkContactPointBouncing,
  MarkDataExportFailed,
  MarkDataExportReady,
  OffboardStaffMember,
  OpenQuarterlyAccessReview,
  ProvisionLabOrgAccess,
  PurgeEphemeral,
  queries,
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
  subscribers,
  UseRecoveryCode,
  VerifyContactPoint,
  WithdrawStaffAccessRequest,
  type JobDeclaration,
} from './registry';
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
} from '@pantheons/contracts/iam';

export { anonymousActor, type IamRuntime, type RequestFacts } from './flows/runtime';
export { completeWithCode, completeWithLink, finishSignIn, isHostRefusal, startSignIn, type LinkOutcome, type MfaNext, type SignedIn, type StartedSignIn } from './flows/sign-in';
export { resolveActor, revokeOtherSessions, revokeSession, signOut, type ActorView, type ResolvedActor } from './flows/session';
export { completeTotpChallenge, confirmTotpSetup, regenerateRecoveryCodes, removeMfaFactor, reportUnrecognisedSignIn, startTotpSetup, useRecoveryCode } from './flows/mfa';
export {
  runDataExportWorkflow,
  MAX_ARCHIVE_BYTES,
  type ArchiveStorePort,
  type DataExportRunOutcome,
  type DataExportWorkflowRuntime,
  type RegisteredExporter,
} from './flows/data-export';
export { confirmLink, handleSendEmailHook, type HookOutcome } from './flows/auth-email';
export { normaliseEmailForContactPoint, removeContactPoint, sendPhoneCode, verifyPhoneCode, type PhoneCodeSent } from './flows/contact-points';
export {
  acceptLabInvitation,
  acceptUrl,
  inviteFirstAdmins,
  configureSso,
  createApiKey,
  inviteLabMember,
  resendLabInvitation,
  rotateApiKey,
  verifySsoDomain,
  type CreatedApiKey,
  type InvitationSent,
} from './flows/lab-access';

export { HmacKeyedHasher } from './infra/keyed-hash';
export { SupabaseAuthPort } from './infra/supabase-auth';
export { SupabaseAuthAdminPort } from './infra/auth-admin-port';
export { JwksTokenVerifier } from './infra/jwt';
export type { FetchLike } from './infra/http';
export type { AuthAdminPort, AuthPort, AuthSession, BotCheckPort, DnsPort, KeyedHasher, SmsPort, TokenVerifier, TotpEnrolment, VerifiedClaims } from './domain/ports';

export { IAM_ERRORS } from './domain/errors';
export { isSignInHost, LANDING_PATH, type SignInHost } from './domain/hosts';
export { safeNextPath } from './domain/next-path';
export { isReachableWhenLimited, LIMITED_SHELL_ALLOWLIST } from './domain/limited-shell';
export { isStepUpRecent, STEP_UP_PATH, stepUpWindowSeconds } from './domain/step-up';
export { maskPhone, normalisePhone, PHONE_CHANNELS, phoneInputSchema, type PhoneChannel } from './domain/phone';
export { API_KEY_SCOPES, apiKeyState, INVITATION_KINDS, LAB_ROLE_CODES, parseApiKey, verificationRecord, type ApiKeyScope, type InvitationKind, type LabRoleCode } from './domain/lab-access';
export { ERASER_MODULES, EXPORTER_MODULES, exportQueryName, outstandingErasers, type ExporterModule } from './domain/registries';
export { permissionGap, type PermissionFacts, type PermissionGap } from './domain/permission';
export { ARCHIVE_README, archiveEntries, buildZipArchive, crc32, isSafeArchiveName } from './domain/archive';
export { DELETE_CONFIRMATION, type ClosureBlocker } from './domain/closure';
