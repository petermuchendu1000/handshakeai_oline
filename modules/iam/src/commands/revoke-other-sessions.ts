/** iam.RevokeOtherSessions (10 §5.1; E-50 "Sign out everywhere else", S-10). Keeps the current session. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { recordAudit } from '../infra/audit';
import { revokeOtherSessionContexts } from '../infra/sign-in-repo';
import { isSignedIn } from './authorize';

export const RevokeOtherSessions = defineCommand({
  name: 'iam.RevokeOtherSessions',
  input: z.object({}),
  output: z.object({ revokedCount: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSignedIn,
  handler: async (ctx) => {
    const userId = ctx.actor.userId as string;
    return ctx.asWriter('iam', async (w) => {
      const revokedCount = await revokeOtherSessionContexts(w, userId, ctx.actor.sessionId as string);
      await recordAudit(w, {
        action: 'logout',
        objectType: 'session',
        objectId: null,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        details: { scope: 'others', revoked_count: revokedCount },
      });
      return ok({ revokedCount });
    });
  },
});
