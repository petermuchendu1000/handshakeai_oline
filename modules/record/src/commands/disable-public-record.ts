/** record.DisablePublicRecord (19 §3.4): `/r/<handle>` returns the "not shared" page with no details (C15). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { findHandle, setHandleStatus } from '../infra/sharing';
import { emitHandleChanged } from './_ops/handles';
import { fail, isPractitioner, ownPractitionerId } from './_support';

export const DisablePublicRecord = defineCommand({
  name: 'record.DisablePublicRecord',
  input: z.object({}),
  output: z.object({ status: z.literal('disabled') }),
  consequential: false,
  errors: ['RECORD.HANDLE_NOT_CLAIMED'],
  authorize: isPractitioner,
  handler: async (ctx) => {
    const practitionerId = ownPractitionerId(ctx);
    const h = await findHandle(ctx.tx, practitionerId);
    if (!h || h.status === 'released') return fail(RECORD_ERRORS.handleNotClaimed);
    return ctx.asWriter('record', async (w) => {
      if (h.status === 'enabled') await setHandleStatus(w, practitionerId, ['enabled'], 'disabled');
      const changed = await emitHandleChanged(ctx, w, practitionerId);
      if (!changed.ok) return changed;
      return ok({ status: 'disabled' as const });
    });
  },
});
