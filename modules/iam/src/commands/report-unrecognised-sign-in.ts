/**
 * iam.ReportUnrecognisedSignIn (10 §5.1; E-50 "Was this you?" → No).
 *
 * "No" is the loudest thing a person can say about their account, so it is treated as such: **every** session
 * ends, including the one the answer was given in, and `iam.unrecognised_sign_in.reported` goes out for 25 to
 * decide whether a protective lock belongs on the account (`35` R-043 — IAM reflects locks, it never decides
 * them).
 *
 * The factors are removed only when the person asks for that as well (10 §5.1 "delete factors only on user
 * confirmation"): an unrecognised sign-in on an account whose second step is working is a reason to end the
 * sessions, not a reason to strip the one control that is holding.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { IamMfaFactorRemoved, IamUnrecognisedSignInReported } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { revokeAllSessions } from '../infra/account-repo';
import { recordAudit } from '../infra/audit';
import { clearMfaEnrolment, findOwnSessionContextById } from '../infra/sign-in-repo';
import { isSignedIn } from './authorize';

export const ReportUnrecognisedSignIn = defineCommand({
  name: 'iam.ReportUnrecognisedSignIn',
  input: z.object({
    sessionContextId: z.uuid(),
    /** E-50's second tick: "also remove my authenticator app". Default off (see the file header). */
    removeFactors: z.boolean().default(false),
  }),
  output: z.object({
    sessionContextId: z.uuid(),
    sessionsRevoked: z.number().int().nonnegative(),
    factorsRemoved: z.boolean(),
  }),
  consequential: false,
  errors: [IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const userId = ctx.actor.userId as string;
    // The event must be the reporter's own. `session_contexts__select__owner` already restricts the read to
    // their rows; the explicit `user_id` match says so in the code as well, so a widened policy cannot make
    // this command act on someone else's session.
    const reported = await findOwnSessionContextById(ctx.tx, input.sessionContextId, userId);
    if (reported === null) return fail(IAM_ERRORS.notFound);

    return ctx.asWriter('iam', async (w) => {
      const sessions = await revokeAllSessions(w, userId, 'unrecognised_sign_in');
      if (input.removeFactors) await clearMfaEnrolment(w, userId);
      await recordAudit(w, {
        action: 'edit',
        objectType: 'session',
        objectId: input.sessionContextId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        details: { security_event: 'unrecognised_sign_in_reported', sessions_revoked: sessions.length, factors_removed: input.removeFactors },
      });
      const emitted = await ctx.emit(
        IamUnrecognisedSignInReported,
        { user_id: formatTypedId('usr', userId), session_context_id: formatTypedId('ses', input.sessionContextId) },
        { aggregateId: input.sessionContextId },
      );
      if (!emitted.ok) return emitted;
      if (input.removeFactors) {
        const removed = await ctx.emit(IamMfaFactorRemoved, { user_id: formatTypedId('usr', userId), reason: 'user' }, { aggregateId: userId });
        if (!removed.ok) return removed;
      }
      return ok({ sessionContextId: input.sessionContextId, sessionsRevoked: sessions.length, factorsRemoved: input.removeFactors });
    });
  },
});
