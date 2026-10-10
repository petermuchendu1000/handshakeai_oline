/**
 * iam.RemoveContactPoint (10 §3.2, §5.1; E-50 "How we reach you"). A person always keeps at least one
 * verified email, because that is how they sign in and how a Standing notice reaches them (`IAM.LAST_EMAIL`).
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { recordAudit } from '../infra/audit';
import { findOwnedContactPoint, markContactPointRemoved } from '../infra/contact-points-repo';
import { isSignedIn } from './authorize';

export const RemoveContactPoint = defineCommand({
  name: 'iam.RemoveContactPoint',
  input: z.object({ contactPointId: z.uuid() }),
  output: z.object({ contactPointId: z.uuid() }),
  consequential: false,
  errors: [IAM_ERRORS.lastEmail.code, IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const point = await findOwnedContactPoint(ctx.tx, input.contactPointId);
    if (point === null) return fail(IAM_ERRORS.notFound);
    if (point.kind === 'email' && point.status === 'verified' && point.verifiedEmailCount <= 1) {
      return fail(IAM_ERRORS.lastEmail);
    }
    return ctx.asWriter('iam', async (w) => {
      if (!(await markContactPointRemoved(w, input.contactPointId))) return fail(IAM_ERRORS.notFound);
      await recordAudit(w, {
        action: 'delete',
        objectType: 'contact_point',
        objectId: input.contactPointId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        subjectUserId: point.userId,
        details: { kind: point.kind },
      });
      return ok({ contactPointId: input.contactPointId });
    });
  },
});
