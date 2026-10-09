/**
 * record.ApplyRecordSharingPause (19 §4.10 item 1; E-35 state): an account review with `pauses_new_record_sharing`
 * (authenticity) stops entries finalised from now on becoming `link` or `public`; nothing already shared is withdrawn
 * and levels are untouched (C18). No DR: 18's account-review decision covers it.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { ensureSettings, setSharingPause } from '../infra/entries';
import { setUnderReviewNote } from '../infra/levels';
import { isAnySystem } from './_support';

export const ApplyRecordSharingPause = defineCommand({
  name: 'record.ApplyRecordSharingPause',
  input: z.object({ practitionerId: z.uuid(), accountReviewId: z.uuid() }),
  output: z.object({ paused: z.boolean() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) =>
    ctx.asWriter('record', async (w) => {
      await ensureSettings(w, input.practitionerId);
      await setSharingPause(w, input.practitionerId, input.accountReviewId);
      await setUnderReviewNote(w, input.practitionerId, 'account_review_open');
      return ok({ paused: true });
    }),
});
