/** staffing.GetPanelCapacity (14 §4.1, §5.2; 12 sync): advisory capacity; AdmitToPanel re-checks under the row lock. */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetPanelCapacity } from '@pantheons/contracts/staffing';
import { either, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findPanel } from '../infra/panels-repo';

export const getPanelCapacity = defineQuery(GetPanelCapacity, {
  authorize: either(isSystemActor, staff('supply_ops', 'delivery_lead', 'vetting_reviewer')),
  handler: async (ctx, input) => {
    const p = await findPanel(ctx.tx, input.panelId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    return ok({ panelId: p.id, intakeStatus: p.intakeStatus, placesRemaining: p.placesRemaining, asOf: ctx.now });
  },
});
