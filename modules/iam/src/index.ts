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

export { manifest } from './manifest';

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
export * from './queries/descriptors';

export { anonymousActor, type IamRuntime, type RequestFacts } from './flows/runtime';
export { completeWithCode, completeWithLink, finishSignIn, isHostRefusal, startSignIn, type LinkOutcome, type MfaNext, type SignedIn, type StartedSignIn } from './flows/sign-in';
export { resolveActor, revokeOtherSessions, revokeSession, signOut, type ActorView, type ResolvedActor } from './flows/session';
export { completeTotpChallenge, confirmTotpSetup, startTotpSetup } from './flows/mfa';
export { confirmLink, handleSendEmailHook, type HookOutcome } from './flows/auth-email';

export { HmacKeyedHasher } from './infra/keyed-hash';
export { SupabaseAuthPort } from './infra/supabase-auth';
export { SupabaseAuthAdminPort } from './infra/auth-admin-port';
export { JwksTokenVerifier } from './infra/jwt';
export type { FetchLike } from './infra/http';
export type { AuthAdminPort, AuthPort, AuthSession, BotCheckPort, KeyedHasher, TokenVerifier, TotpEnrolment, VerifiedClaims } from './domain/ports';

export { IAM_ERRORS } from './domain/errors';
export { isSignInHost, LANDING_PATH, type SignInHost } from './domain/hosts';
export { safeNextPath } from './domain/next-path';
export { isReachableWhenLimited, LIMITED_SHELL_ALLOWLIST } from './domain/limited-shell';
