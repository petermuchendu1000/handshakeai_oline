/**
 * staffing.GetPanelFacts (14 §5.2; 12 sync): a panel's own facts by id, or by the field it serves.
 *
 * 14's two existing panel surfaces could not answer 12. `GetPanelOutlook` takes no input and is
 * `authorize: isPractitioner`, so a staff or system caller got FORBIDDEN; `GetPanelStatus` is keyed by slug, and
 * 12 holds a panel **id**. The result was an E-05 lede with no panel name and a capacity-waitlist draft that could
 * not state the date the applicant is waiting for (12 §4.1, C7, LG-WAIT).
 *
 * `fieldId` answers the field panel of an engagement's field, which is how an engagement-target application finds
 * the panel an admitted applicant joins: panels are 14's entity and 13 holds no panel column (R-021).
 *
 * The facts are the ones `staffing.public_panels_v` already publishes to anyone, so the only gate is that the
 * caller is the system or staff — a panel is network data, not tenant data, and this answer names no person.
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetPanelFacts } from '@pantheons/contracts/staffing';
import { either, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findPanel, findPanelByField, publishedExpectedAsOf } from '../infra/panels-repo';

export const getPanelFacts = defineQuery(GetPanelFacts, {
  authorize: either(isSystemActor, staff('supply_ops', 'delivery_lead', 'vetting_reviewer', 'qa_lead', 'ts_lead')),
  handler: async (ctx, input) => {
    if (input.panelId === undefined && input.fieldId === undefined) return fail(STAFFING_ERRORS.notFound);
    const panel = input.panelId !== undefined ? await findPanel(ctx.tx, input.panelId) : await findPanelByField(ctx.tx, input.fieldId as string);
    if (!panel) return ok({ panel: null, asOf: ctx.now });
    return ok({
      panel: {
        panelId: panel.id,
        fieldId: panel.fieldId,
        slug: panel.slug,
        displayNameKey: panel.displayNameKey,
        intakeStatus: panel.intakeStatus,
        forecastStatus: panel.forecastStatus,
        publishedExpectedOn: panel.publishedExpectedOn,
        publishedExpectedAsOf: await publishedExpectedAsOf(ctx.tx, panel.id),
        placesRemaining: panel.placesRemaining,
        isListed: panel.isListed,
      },
      asOf: ctx.now,
    });
  },
});
