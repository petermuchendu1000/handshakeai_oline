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
import { getActorContext } from './queries/get-actor-context';
import { getGatedRouteContext } from './queries/get-gated-route-context';
import { getMfaStatus } from './queries/get-mfa-status';
import { getSessionExpiry } from './queries/get-session-expiry';
import { getSignInStatus } from './queries/get-sign-in-status';
import { listSessions } from './queries/list-sessions';
import { listStaffGrants } from './queries/list-staff-grants';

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
export { GetActorContext, GetGatedRouteContext, GetMfaStatus, GetSessionExpiry, GetSignInStatus, ListSessions, ListStaffGrants } from '@pantheons/contracts/iam';
