/**
 * iam.SelectLabOrg (10 §5.1; the lab shell's tenant switcher). A lab member who belongs to more than one
 * tenant moves this session from one to the other; it is not a new sign-in, so nothing but
 * `session_contexts.lab_org_id` changes and the assurance level is untouched.
 *
 * Data minimisation (principle 4): the membership check answers with an id or nothing. The command never reads
 * the tenant's name, the member's role or anything else about either side — a switcher needs to know "yes, this
 * person is a member here", and that is all it is told.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { recordAudit } from '../infra/audit';
import { activeMembershipId, switchSessionLabOrg } from '../infra/sign-in-repo';

export const SelectLabOrg = defineCommand({
  name: 'iam.SelectLabOrg',
  input: z.object({ labOrgId: z.uuid() }),
  output: z.object({ sessionContextId: z.uuid(), labOrgId: z.uuid(), changed: z.boolean() }),
  consequential: false,
  errors: [IAM_ERRORS.notAMember.code, IAM_ERRORS.notFound.code],
  /** Only a lab session has a tenant to switch; a practitioner or staff session has none (00 §5.1). */
  authorize: (actor) => actor.kind === 'lab_member' && actor.userId !== null && actor.sessionId !== undefined,
  handler: async (ctx, input) => {
    const userId = ctx.actor.userId as string;
    const sessionId = ctx.actor.sessionId as string;
    // Read as the actor: `lab_memberships__select__own` already restricts this to the person's own rows.
    if ((await activeMembershipId(ctx.tx, userId, input.labOrgId)) === null) return fail(IAM_ERRORS.notAMember);
    const alreadyHere = ctx.actor.labOrgId === input.labOrgId;

    return ctx.asWriter('iam', async (w) => {
      const sessionContextId = await switchSessionLabOrg(w, sessionId, userId, input.labOrgId);
      if (sessionContextId === null) return fail(IAM_ERRORS.notFound);
      await recordAudit(w, {
        action: 'edit',
        objectType: 'session',
        objectId: sessionContextId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        labOrgId: input.labOrgId,
        details: { change: 'lab_org_selected' },
      });
      return ok({ sessionContextId, labOrgId: input.labOrgId, changed: !alreadyHere });
    });
  },
});
