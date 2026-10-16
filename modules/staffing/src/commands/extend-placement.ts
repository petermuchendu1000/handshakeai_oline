/**
 * staffing.ExtendPlacement (14 §4.11; A-07, E-23): the planned end moves later only (trigger backs it up); a live
 * planned-end notice is amended to the new date. DR `PLACEMENT/extend`.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPlacementExtended } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { sha256Text } from '../infra/db';
import { amendmentsOf, insertAmendment, noticesWhere } from '../infra/endings-repo';
import { findPlacement, setPlannedEnd } from '../infra/placements-repo';
import { staffCan } from '../infra/scope';
import { decide } from './_shared';

export const ExtendPlacement = defineCommand({
  name: 'staffing.ExtendPlacement',
  input: z.object({ placementId: z.uuid(), newPlannedEndOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reasoning: z.string().trim().min(1).max(4000) }),
  output: z.object({ placementId: z.uuid(), plannedEndOn: z.string() }),
  consequential: true,
  reasonFamily: 'PLACEMENT',
  commitments: ['C2'],
  errors: [STAFFING_ERRORS.endDateEarlier.code],
  authorize: staff('delivery_lead'),
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'endings:write', p.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (p.status === 'ended') return fail(STAFFING_ERRORS.invalidTransition);
    if (p.plannedEndOn === null || input.newPlannedEndOn <= p.plannedEndOn) return fail(STAFFING_ERRORS.endDateEarlier);
    // Held in a local because the guard's narrowing does not survive into the writer closure below, where the
    // event is emitted: `old_planned_end_on` is a required date on the contract, and a placement with no planned
    // end has already been refused here.
    const oldPlannedEndOn = p.plannedEndOn;
    const dr = await decide(ctx, {
      action: 'PLACEMENT/extend', reasoning: input.reasoning, subject: { type: 'placement', id: p.id }, subjectPractitionerId: p.practitionerId, labOrgId: p.labOrgId, commitments: ['C2'],
      facts: { old_planned_end_on: oldPlannedEndOn, new_planned_end_on: input.newPlannedEndOn },
    });
    if (!dr.ok) return dr;
    const live = (await noticesWhere(ctx.tx, { placementId: p.id, statuses: ['issued'] })).find((n) => n.kind === 'planned_end');
    return ctx.asWriter('staffing', async (w) => {
      await setPlannedEnd(w, p.id, input.newPlannedEndOn);
      if (live && input.newPlannedEndOn > live.endOn) {
        await insertAmendment(w, { labOrgId: p.labOrgId, noticeId: live.id, amendmentNo: (await amendmentsOf(w, live.id)).length + 1, oldEndOn: live.endOn, newEndOn: input.newPlannedEndOn, oldMinor: live.windDownMinor, newMinor: live.windDownMinor, reasonSha256: await sha256Text(w, input.reasoning), drId: dr.value });
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'placement', objectId: p.id, labOrgId: p.labOrgId, decisionRecordId: dr.value, details: { planned_end_on: input.newPlannedEndOn } });
      const e = await ctx.emit(StaffingPlacementExtended, { placement_id: formatTypedId('plc', p.id), old_planned_end_on: oldPlannedEndOn, new_planned_end_on: input.newPlannedEndOn }, { aggregateId: p.id, tenantId: p.labOrgId, subjectPractitionerId: p.practitionerId });
      return e.ok ? ok({ placementId: p.id, plannedEndOn: input.newPlannedEndOn }) : e;
    });
  },
});
