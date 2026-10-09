/** iam.GetMfaStatus (10 §5.2; S-04, E-50): enrolment, live recovery codes and whether MFA is required. */
import { defineQuery, ok } from '@pantheons/kernel';
import { isSignedIn } from '../commands/authorize';
import { mfaRequirement } from '../domain/mfa-policy';
import { recoveryCodesRemaining, resolveSession } from '../infra/actor-repo';
import { GetMfaStatus } from '@pantheons/contracts/iam';

export const getMfaStatus = defineQuery(GetMfaStatus, {
  authorize: isSignedIn,
  handler: async (ctx) => {
    const row = await resolveSession(ctx.tx, ctx.actor.sessionId as string);
    const kind = ctx.actor.kind === 'lab_member' || ctx.actor.kind === 'staff' ? ctx.actor.kind : 'practitioner';
    const policy = mfaRequirement({ actorKind: kind });
    return ok({
      mfaEnrolled: row?.mfaEnrolled ?? false,
      recoveryCodesRemaining: await recoveryCodesRemaining(ctx.tx),
      requirement: policy.requirement,
      reason: policy.reason,
    });
  },
});
