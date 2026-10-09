/**
 * staffing.PromoteFromWaitlist (14 §3.2, §4.2; C7): system, after an intake opens places. Members move in the
 * published order rule, one DR `PANEL/admit_from_waitlist` each (rule version, causation = the intake DR).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { promoteWaitlisted } from './_promotion';

export const PromoteFromWaitlist = defineCommand({
  name: 'staffing.PromoteFromWaitlist',
  input: z.object({ panelId: z.uuid(), intakeSettingId: z.uuid().optional(), causationDrId: z.uuid().nullable().default(null) }),
  output: z.object({ promoted: z.number().int() }),
  // One DR per promoted member; no place, no promotion and no DR.
  consequential: false,
  commitments: ['C7'],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const r = await promoteWaitlisted(ctx, input.panelId, input.causationDrId);
    return r.ok ? ok(r.value) : r;
  },
});
