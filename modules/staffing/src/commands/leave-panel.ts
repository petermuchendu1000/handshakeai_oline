/**
 * staffing.LeavePanel (14 §3.2; I-19): the practitioner's own choice, or account closure (system). Staff can never
 * make a member inactive: that would be a removal, which is an 18 restriction (C4). DR `PANEL/leave`.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPanelMembershipLeft } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { either, isPractitioner, isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findMembership, leaveMembership } from '../infra/panels-repo';
import { decide } from './_shared';

export const LeavePanel = defineCommand({
  name: 'staffing.LeavePanel',
  input: z.object({ panelId: z.uuid(), practitionerId: z.uuid().optional() }),
  output: z.object({ membershipId: z.uuid() }),
  consequential: true,
  reasonFamily: 'PANEL',
  errors: [STAFFING_ERRORS.notFound.code],
  authorize: either(isPractitioner, isSystemActor),
  handler: async (ctx, input) => {
    const practitionerId = ctx.actor.kind === 'practitioner' ? (ctx.actor.practitionerId as string) : input.practitionerId;
    if (!practitionerId) return fail(STAFFING_ERRORS.validation);
    const m = await findMembership(ctx.tx, input.panelId, practitionerId);
    if (!m || m.status === 'inactive') return fail(STAFFING_ERRORS.notFound);
    const closing = ctx.actor.kind === 'system';
    const dr = await decide(ctx, {
      // Both texts clear `decision_action_types.min_reasoning_chars` (40 by default, 18 §2.2): the closure text
      // was 23 characters and failed `STANDING.REASONING_TOO_SHORT` the moment PANEL/leave was catalogued.
      action: 'PANEL/leave', reasoning: closing ? 'The account was closed, so the panel membership becomes inactive.' : 'The practitioner chose to leave the panel.',
      subject: { type: 'panel_membership', id: m.id }, subjectPractitionerId: practitionerId, commitments: ['C7'],
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('staffing', async (w) => {
      if (!(await leaveMembership(w, m.id, closing ? 'account_closed' : 'practitioner_left', dr.value))) return fail(STAFFING_ERRORS.invalidTransition);
      await ctx.recordAudit({ action: 'edit', objectType: 'panel_membership', objectId: m.id, details: { status: 'inactive' } });
      const e = await ctx.emit(StaffingPanelMembershipLeft, { membership_id: formatTypedId('pmb', m.id), panel_id: formatTypedId('pnl', input.panelId) }, { aggregateId: m.id, subjectPractitionerId: practitionerId });
      return e.ok ? ok({ membershipId: m.id }) : e;
    });
  },
});
