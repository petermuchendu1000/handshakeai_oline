/** comms.LiftSuppression (22 §5.1; A-30 deliverability tab): support or comms staff lift a suppression with a reason. */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { liftSuppression } from '../infra/settings-repo';
import { hasAnyStaffRole } from './authorize';

export const LiftSuppression = defineCommand({
  name: 'comms.LiftSuppression',
  input: z.object({ suppressionId: z.uuid(), reason: z.string().min(5).max(300) }),
  output: z.object({ suppressionId: z.uuid() }),
  consequential: false,
  errors: [COMMS_ERRORS.invalidState.code],
  authorize: (actor) => hasAnyStaffRole(actor, ['support_agent', 'comms_editor']),
  handler: async (ctx, input) =>
    ctx.asWriter('comms', async (w) => {
      if (!(await liftSuppression(w, input.suppressionId, ctx.actor.userId as string, input.reason))) return fail(COMMS_ERRORS.invalidState);
      await ctx.recordAudit({ action: 'edit', objectType: 'suppression', objectId: input.suppressionId, details: { lifted: true } });
      return ok({ suppressionId: input.suppressionId });
    }),
});
