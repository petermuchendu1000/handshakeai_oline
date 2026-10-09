/** staffing.DeleteCandidateFeatures (14 §5.4 `onAccountDeleted`): the projection row goes with the account. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { deleteFeatures } from '../infra/features-repo';

export const DeleteCandidateFeatures = defineCommand({
  name: 'staffing.DeleteCandidateFeatures',
  input: z.object({ practitionerId: z.uuid() }),
  output: z.object({ deleted: z.boolean() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => ctx.asWriter('staffing', async (w) => {
    await deleteFeatures(w, input.practitionerId);
    return ok({ deleted: true });
  }),
});
