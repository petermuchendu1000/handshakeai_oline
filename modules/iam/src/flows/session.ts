/**
 * Every request: resolving the actor (10 §4.3). The token is verified first (signature, expiry); the database then
 * decides through GetActorContext, run with the provisional actor the token names. A sliding session is touched
 * at most every `iam.session_touch_seconds` (ExtendSession).
 */
import { ok, type ActorContext, type Result } from '@pantheons/kernel';
import type { z } from 'zod';
import { ExtendSession } from '../commands/extend-session';
import { RevokeOtherSessions } from '../commands/revoke-other-sessions';
import { RevokeSession } from '../commands/revoke-session';
import { ACTOR_KIND_FOR_HOST } from '../domain/hosts';
import { GetActorContext } from '@pantheons/contracts/iam';
import type { IamRuntime, RequestFacts } from './runtime';

export type ActorView = Extract<z.output<typeof GetActorContext.output>, { status: 'active' }>;

export type ResolvedActor =
  /** No token, or a token that does not verify. */
  | { readonly status: 'anonymous' }
  /** The access token expired: refresh through `/api/auth/refresh` (cookies can be set only there). */
  | { readonly status: 'expired' }
  /** The session is revoked, expired by policy, or not valid on this host: S-05 / S-10. */
  | { readonly status: 'signed_out' }
  | { readonly status: 'active'; readonly actor: ActorContext; readonly view: ActorView };

export async function resolveActor(rt: IamRuntime, req: RequestFacts, accessToken: string | null): Promise<ResolvedActor> {
  if (!accessToken) return { status: 'anonymous' };
  const claims = await rt.tokens.verify(accessToken);
  if (claims === null) return { status: 'expired' };
  const provisional: ActorContext = {
    kind: ACTOR_KIND_FOR_HOST[req.host],
    userId: claims.userId,
    sessionId: claims.sessionId,
    correlationId: req.correlationId,
    locale: 'en',
    timeZone: 'UTC',
  };
  const result = await rt.query(GetActorContext, provisional, { host: req.host, userId: claims.userId, sessionId: claims.sessionId });
  if (!result.ok || result.value.status !== 'active') return { status: 'signed_out' };
  const view = result.value;
  const actor: ActorContext = {
    kind: view.kind,
    userId: view.userId,
    sessionId: view.sessionId,
    aal: view.aal, // as iam.session_contexts records it; app.staff_can requires aal2
    ...(view.practitionerId ? { practitionerId: view.practitionerId } : {}),
    ...(view.labOrgId ? { labOrgId: view.labOrgId } : {}),
    ...(view.kind === 'staff' ? { staffRoles: view.staffRoles } : {}),
    correlationId: req.correlationId,
    locale: view.locale,
    timeZone: view.timeZone,
  };
  if (view.needsTouch) await rt.command(ExtendSession, actor, {});
  return { status: 'active', actor, view };
}

/** Sign out of this session: revoke it (immediate, I-10-06), then end the provider session. */
export async function signOut(rt: IamRuntime, actor: ActorContext, sessionContextId: string, accessToken: string): Promise<Result<void>> {
  const revoked = await rt.command(RevokeSession, actor, { sessionContextId });
  if (!revoked.ok) return revoked;
  await rt.auth.signOut(accessToken, 'local');
  return ok();
}

/** E-50 "Sign out" on another session: revocation is already effective through app.actor_kind(). */
export async function revokeSession(rt: IamRuntime, actor: ActorContext, sessionContextId: string): Promise<Result<{ wasCurrent: boolean }>> {
  const revoked = await rt.command(RevokeSession, actor, { sessionContextId });
  return revoked.ok ? ok({ wasCurrent: revoked.value.wasCurrent }) : revoked;
}

/** E-50 "Sign out everywhere else". */
export async function revokeOtherSessions(rt: IamRuntime, actor: ActorContext, accessToken: string): Promise<Result<{ revokedCount: number }>> {
  const revoked = await rt.command(RevokeOtherSessions, actor, {});
  if (!revoked.ok) return revoked;
  await rt.auth.signOut(accessToken, 'others');
  return ok(revoked.value);
}
