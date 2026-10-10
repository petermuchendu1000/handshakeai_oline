/**
 * IAM's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/iam` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import { CompleteSignIn } from './commands/complete-sign-in';
import { EnrollMfaFactor } from './commands/enroll-mfa-factor';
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

export const commands: readonly AnyCommandDefinition[] = [
  RequestSignIn,
  CompleteSignIn,
  EnrollMfaFactor,
  RevokeSession,
  RevokeOtherSessions,
  ExtendSession,
  RecordAuthEmailSent,
  RecordActorKindHeld,
  ExpireGrants,
] as unknown as readonly AnyCommandDefinition[];

export const queries: readonly QueryDefinition[] = [
  getActorContext,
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
] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';
export {
  CompleteSignIn,
  EnrollMfaFactor,
  ExpireGrants,
  ExtendSession,
  RecordActorKindHeld,
  RecordAuthEmailSent,
  RequestSignIn,
  RevokeOtherSessions,
  RevokeSession,
};
export {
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
