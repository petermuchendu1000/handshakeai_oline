/**
 * iam.ExtendSession (10 §5.1, §4.10; S-10 "Stay signed in"; also the throttled session touch of 10 §4.3 item 3).
 * Only sliding (practitioner) sessions extend, and never past their absolute expiry.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { slideIdleExpiry } from '../domain/session-policy';
import { readNumbers } from '../infra/parameters';
import { findSessionContext, touchSessionContext } from '../infra/sign-in-repo';
import { isSignedIn } from './authorize';

export const ExtendSession = defineCommand({
  name: 'iam.ExtendSession',
  input: z.object({}),
  output: z.object({ idleExpiresAt: z.string() }),
  consequential: false,
  errors: [IAM_ERRORS.sessionNotExtendable.code],
  authorize: isSignedIn,
  handler: async (ctx) => {
    const session = await findSessionContext(ctx.tx, ctx.actor.sessionId as string);
    if (session === null || session.host !== 'app') return fail(IAM_ERRORS.sessionNotExtendable);
    const params = await readNumbers(ctx, ['iam.practitioner_session_idle_hours']);
    if (!params.ok) return params;
    const idleExpiresAt = slideIdleExpiry(ctx.now, session.absoluteExpiresAt, params.value['iam.practitioner_session_idle_hours']);
    return ctx.asWriter('iam', async (w) => {
      const touched = await touchSessionContext(w, session.sessionId, session.userId, idleExpiresAt);
      return touched ? ok({ idleExpiresAt }) : fail(IAM_ERRORS.sessionNotExtendable);
    });
  },
});
