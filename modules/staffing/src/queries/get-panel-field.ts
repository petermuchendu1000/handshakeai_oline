/**
 * staffing.GetPanelField (14 §5.2; 19 sync, 35 R-070): the field a panel belongs to. 19's handler for
 * `staffing.panel_membership.admitted` has only the panel id in the payload and dead-letters without this; a panel
 * is network data, not tenant data, so the answer carries no practitioner and no lab.
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetPanelField } from '@pantheons/contracts/staffing';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findPanel } from '../infra/panels-repo';

export const getPanelField = defineQuery(GetPanelField, {
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const panel = await findPanel(ctx.tx, input.panelId);
    if (!panel) return fail(STAFFING_ERRORS.notFound);
    return ok({ panelId: panel.id, fieldId: panel.fieldId });
  },
});
