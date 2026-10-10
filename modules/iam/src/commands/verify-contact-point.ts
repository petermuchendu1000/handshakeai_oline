/**
 * iam.VerifyContactPoint (10 §3.2, §4.9, §5.1; E-09). The typed code reaches the command only as its keyed
 * hash, so a log or an error detail can never carry it (I-10-13). Verifying a phone adds no factor: the
 * session's assurance level is untouched (I-10-11).
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { IamContactPointVerified } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { checkPhoneChallenge } from '../domain/phone';
import { recordAudit } from '../infra/audit';
import { countChallengeAttempt, findLiveChallenge, markContactPointVerified } from '../infra/contact-points-repo';
import { readContactConsents } from '../infra/directory-repo';
import { readNumber } from '../infra/parameters';
import { isSignedIn } from './authorize';

export const VerifyContactPoint = defineCommand({
  name: 'iam.VerifyContactPoint',
  input: z.object({ contactPointId: z.uuid(), codeSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ contactPointId: z.uuid(), kind: z.enum(['email', 'phone']) }),
  consequential: false,
  errors: [IAM_ERRORS.codeInvalid.code, IAM_ERRORS.codeExpired.code, IAM_ERRORS.rateLimited.code, IAM_ERRORS.contactPointInUse.code, IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const maxAttempts = await readNumber(ctx, 'iam.otp_max_attempts');
    if (!maxAttempts.ok) return maxAttempts;
    // RLS hides other people's contact points, so a challenge found here belongs to the actor.
    const challenge = await findLiveChallenge(ctx.tx, input.contactPointId);
    if (challenge === null) return fail(IAM_ERRORS.notFound);

    const outcome = checkPhoneChallenge(challenge, input.codeSha256, ctx.now, maxAttempts.value);
    if (outcome !== 'verified') {
      // A wrong code still counts, and the count is committed: the attempt must survive the refusal, so the
      // write happens in its own statement and the command returns success-shaped failure through `fail`
      // only after it. (`fail` rolls the transaction back, so the count is written by a separate command path:
      // the flow re-runs CountContactCodeAttempt. See flows/contact-points.ts.)
      return fail(
        outcome === 'expired' || outcome === 'consumed'
          ? IAM_ERRORS.codeExpired
          : outcome === 'locked'
            ? IAM_ERRORS.rateLimited
            : IAM_ERRORS.codeInvalid,
      );
    }

    const userId = ctx.actor.userId as string;
    return ctx.asWriter('iam', async (w) => {
      const verified = await markContactPointVerified(
        w,
        challenge.challengeId,
        challenge.contactPointId,
        challenge.channel === 'whatsapp' ? 'whatsapp_code' : 'sms_code',
      );
      // Someone else verified the same value between "Send code" and "Verify": E-09 routes to a person.
      if (!verified) return fail(IAM_ERRORS.contactPointInUse);
      const consents = await readContactConsents(w, userId);
      await recordAudit(w, {
        action: 'edit',
        objectType: 'contact_point',
        objectId: challenge.contactPointId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        details: { kind: challenge.kind, change: 'verified' },
      });
      const emitted = await ctx.emit(
        IamContactPointVerified,
        {
          user_id: formatTypedId('usr', userId),
          contact_point_id: formatTypedId('cpt', challenge.contactPointId),
          kind: challenge.kind,
          channel: challenge.kind === 'phone' ? challenge.channel : 'email',
          consent_security_messages: consents.consentSecurityMessagesAt !== null,
          consent_alerts: consents.consentAlertsAt !== null,
        },
        { aggregateId: challenge.contactPointId },
      );
      if (!emitted.ok) return emitted;
      return ok({ contactPointId: challenge.contactPointId, kind: challenge.kind });
    });
  },
});

/**
 * iam.CountContactCodeAttempt: the attempt counter behind E-09's "5 tries then ask for a new code". It is a
 * separate command because a refused `VerifyContactPoint` rolls its own transaction back (37 §2), and an
 * attempt that is not counted would make the limit unenforceable.
 */
export const CountContactCodeAttempt = defineCommand({
  name: 'iam.CountContactCodeAttempt',
  input: z.object({ contactPointId: z.uuid() }),
  output: z.object({ counted: z.boolean() }),
  consequential: false,
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const challenge = await findLiveChallenge(ctx.tx, input.contactPointId);
    if (challenge === null) return ok({ counted: false });
    return ctx.asWriter('iam', async (w) => {
      await countChallengeAttempt(w, challenge.challengeId);
      return ok({ counted: true });
    });
  },
});
