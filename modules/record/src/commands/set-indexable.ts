/** record.SetIndexable (19 §3.4; D-18, Q-2.4): search engines may index `/r/<handle>` only when the owner opts in. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { setIndexable } from '../infra/sharing';
import { emitHandleChanged } from './_ops/handles';
import { fail, isPractitioner, ownPractitionerId } from './_support';

export const SetIndexable = defineCommand({
  name: 'record.SetIndexable',
  input: z.object({ isIndexable: z.boolean() }),
  output: z.object({ isIndexable: z.boolean() }),
  consequential: false,
  errors: ['RECORD.PUBLIC_RECORD_NOT_ENABLED'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ownPractitionerId(ctx);
    return ctx.asWriter('record', async (w) => {
      if (!(await setIndexable(w, practitionerId, input.isIndexable))) return fail(RECORD_ERRORS.publicRecordNotEnabled);
      const changed = await emitHandleChanged(ctx, w, practitionerId);
      if (!changed.ok) return changed;
      return ok({ isIndexable: input.isIndexable });
    });
  },
});
