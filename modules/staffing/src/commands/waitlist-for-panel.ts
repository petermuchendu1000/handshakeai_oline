/**
 * staffing.WaitlistForPanel (14 §3.2, §4.1 item 5; C7, D-47), from `vetting.application.decided` outcome
 * `waitlist` (a human-confirmed capacity waitlist). DR `PANEL/waitlist`; the practitioner hears "You're in line for
 * the next opening" from `staffing.panel_membership.waitlisted` (R-036).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { applyAdmission } from './_membership';

export const WaitlistForPanel = defineCommand({
  name: 'staffing.WaitlistForPanel',
  input: z.object({ applicationId: z.uuid(), vettingDecisionId: z.uuid(), panelId: z.uuid(), practitionerId: z.uuid(), vettingDrId: z.uuid() }),
  output: z.object({ membershipId: z.string(), status: z.enum(['admitted', 'waitlisted']), duplicate: z.boolean() }),
  // DR `PANEL/waitlist` on every new membership; a redelivered decision for an existing member records nothing.
  consequential: false,
  commitments: ['C7'],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const outcome = await applyAdmission(ctx, input, false);
    return outcome.ok ? ok(outcome.value) : outcome;
  },
});
