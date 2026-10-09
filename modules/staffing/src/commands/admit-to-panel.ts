/**
 * staffing.AdmitToPanel (14 §4.1, §3.2; C7, X9, R-098), from `vetting.application.decided` outcome `admit`. Takes
 * a place under the panel row lock; a straight admit writes no DR of its own and carries 12's `APP/admit` DR on
 * `staffing.panel_membership.admitted`; a capacity race waitlists with DR `PANEL/waitlist`. Idempotent per
 * (panel, practitioner): a redelivery finds the membership and does nothing.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { applyAdmission } from './_membership';

export const AdmitToPanel = defineCommand({
  name: 'staffing.AdmitToPanel',
  input: z.object({ applicationId: z.uuid(), vettingDecisionId: z.uuid(), panelId: z.uuid(), practitionerId: z.uuid(), vettingDrId: z.uuid() }),
  output: z.object({ membershipId: z.string(), status: z.enum(['admitted', 'waitlisted']), duplicate: z.boolean() }),
  // Conditional DR (R-098): only the capacity race is staffing's decision.
  consequential: false,
  commitments: ['C7'],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const outcome = await applyAdmission(ctx, input, true);
    return outcome.ok ? ok(outcome.value) : outcome;
  },
});
