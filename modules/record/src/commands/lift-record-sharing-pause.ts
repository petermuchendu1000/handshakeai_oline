/** record.LiftRecordSharingPause (19 §4.10 item 2): the review that paused sharing was decided; the pause lifts. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { findSettings, setSharingPause } from '../infra/entries';
import { setUnderReviewNote } from '../infra/levels';
import { isAnySystem } from './_support';

export const LiftRecordSharingPause = defineCommand({
  name: 'record.LiftRecordSharingPause',
  input: z.object({ practitionerId: z.uuid(), accountReviewId: z.uuid() }),
  output: z.object({ lifted: z.boolean() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const settings = await findSettings(ctx.tx, input.practitionerId);
    if (!settings || settings.pause_reason_account_review_id !== input.accountReviewId) return ok({ lifted: false });
    return ctx.asWriter('record', async (w) => {
      await setSharingPause(w, input.practitionerId, null);
      await setUnderReviewNote(w, input.practitionerId, null, 'account_review_open');
      return ok({ lifted: true });
    });
  },
});
