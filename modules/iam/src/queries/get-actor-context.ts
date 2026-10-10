/**
 * iam.GetActorContext (10 §5.2, §4.3). Runs inside `db.withActor` with the PROVISIONAL actor named by the verified
 * token (kind decided by the host, user and session ids from the token). The database confirms it through
 * `app.actor_kind()`: anything else (missing, revoked, expired, other user, other kind, deleted user) returns
 * `signed_out`, and the page shows S-05 or S-10 with `next` preserved. Memberships, grants and roles are re-read
 * on every request, so revocation is immediate (no cache).
 */
import { defineQuery, ok, secondsBetween } from '@pantheons/kernel';
import { ACTOR_KIND_FOR_HOST } from '../domain/hosts';
import { mfaRequirement } from '../domain/mfa-policy';
import { readNumbers } from '../infra/parameters';
import { activeStaffRoleCodes, resolveSession } from '../infra/actor-repo';
import { GetActorContext } from '@pantheons/contracts/iam';

export const getActorContext = defineQuery(GetActorContext, {
  authorize: (actor, input) => actor.userId === input.userId && actor.sessionId === input.sessionId && actor.kind === ACTOR_KIND_FOR_HOST[input.host],
  handler: async (ctx, input) => {
    const row = await resolveSession(ctx.tx, input.sessionId);
    const expected = ACTOR_KIND_FOR_HOST[input.host];
    if (row === null || row.actorKind !== expected || row.userStatus === 'deleted') return ok({ status: 'signed_out' as const });
    const staffRoles = expected === 'staff' && row.staffMemberId ? await activeStaffRoleCodes(ctx.tx, row.staffMemberId) : [];
    const params = await readNumbers(ctx, ['iam.session_touch_seconds']);
    if (!params.ok) return params;
    const sliding = input.host === 'app';
    return ok({
      status: 'active' as const,
      kind: expected,
      userId: input.userId,
      sessionId: input.sessionId,
      sessionContextId: row.sessionContextId,
      practitionerId: row.practitionerId,
      labOrgId: row.labOrgId,
      staffRoles,
      aal: row.aal,
      mfaEnrolled: row.mfaEnrolled,
      // 10 §4.2 item 3 / 35 R-080. Staff are always required; a lab member is required when their role or
      // their organisation's policy says so — which is the same fact `app.has_lab_permission` refuses on, so
      // answering `nudged` here left an un-enrolled lab member refused by RLS everywhere with nothing to do
      // about it. The practitioner facts (Restricted-tier engagement, Referee) arrive with 14 and 16.
      mfaRequirement: mfaRequirement({ actorKind: expected, labRoleRequiresMfa: row.labMfaRequired }).requirement,
      limited: row.userStatus === 'limited',
      deletionScheduled: row.userStatus === 'deletion_scheduled',
      locale: row.locale,
      timeZone: row.timeZone,
      idleExpiresAt: row.idleExpiresAt,
      absoluteExpiresAt: row.absoluteExpiresAt,
      needsTouch: sliding && secondsBetween(row.lastSeenAt, ctx.now) >= params.value['iam.session_touch_seconds'],
      sliding,
    });
  },
});
