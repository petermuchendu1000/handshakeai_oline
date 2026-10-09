/** record.EnablePublicRecord (19 §3.4, E-36): publishes `/r/<handle>` (masthead at least); not indexed unless opted in (REC-6). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { ensureSettings } from '../infra/entries';
import { findHandle, setHandleStatus } from '../infra/sharing';
import { emitHandleChanged } from './_ops/handles';
import { fail, isPractitioner, ownPractitionerId } from './_support';

export const EnablePublicRecord = defineCommand({
  name: 'record.EnablePublicRecord',
  input: z.object({}),
  output: z.object({ status: z.literal('enabled') }),
  consequential: false,
  errors: ['RECORD.HANDLE_NOT_CLAIMED'],
  authorize: isPractitioner,
  handler: async (ctx) => {
    const practitionerId = ownPractitionerId(ctx);
    const h = await findHandle(ctx.tx, practitionerId);
    if (!h || h.status === 'released') return fail(RECORD_ERRORS.handleNotClaimed);
    return ctx.asWriter('record', async (w) => {
      await ensureSettings(w, practitionerId);
      if (h.status !== 'enabled') await setHandleStatus(w, practitionerId, ['disabled'], 'enabled');
      const changed = await emitHandleChanged(ctx, w, practitionerId);
      if (!changed.ok) return changed;
      return ok({ status: 'enabled' as const });
    });
  },
});
