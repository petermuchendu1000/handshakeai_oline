/**
 * iam.RevokeSession (10 §5.1; E-50 "Sign out" per session, and signing out of the current one). Revocation is
 * immediate for server requests and Realtime because `app.actor_kind()` reads `revoked_at`
 * (I-10-06 `iam.revoked_session_reads_nothing`); the provider sign-out is an after-commit step of the flow.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { recordAudit } from '../infra/audit';
import { findSessionContext, revokeSessionContext } from '../infra/sign-in-repo';
import { isSignedIn } from './authorize';

export const RevokeSession = defineCommand({
  name: 'iam.RevokeSession',
  input: z.object({ sessionContextId: z.uuid() }),
  output: z.object({ sessionId: z.uuid(), wasCurrent: z.boolean() }),
  consequential: false,
  errors: [IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const userId = ctx.actor.userId as string;
    const current = await findSessionContext(ctx.tx, ctx.actor.sessionId as string);
    const wasCurrent = current?.id === input.sessionContextId;
    return ctx.asWriter('iam', async (w) => {
      const sessionId = await revokeSessionContext(w, input.sessionContextId, userId, wasCurrent ? 'signed_out' : 'revoked_by_user');
      if (sessionId === null) return fail(IAM_ERRORS.notFound);
      await recordAudit(w, {
        action: 'logout',
        objectType: 'session',
        objectId: input.sessionContextId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        labOrgId: ctx.actor.labOrgId ?? null,
        details: { current: wasCurrent },
      });
      return ok({ sessionId, wasCurrent });
    });
  },
});
