/** staffing.GetOnboarding (14 §4.8; E-20): steps with paid labels and estimates, the summary and the locked terms. */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetOnboarding } from '@pantheons/contracts/staffing';
import { either, isPractitioner, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { onboardingSummary } from '../domain/placements';
import { offerTermsSchema } from '../domain/offers';
import { sql } from '../infra/db';
import { findPlacement, stepsOf } from '../infra/placements-repo';

export const getOnboarding = defineQuery(GetOnboarding, {
  authorize: either(isPractitioner, staff('delivery_lead', 'supply_ops')),
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    const steps = await stepsOf(ctx.tx, p.id);
    const rev = (await sql(ctx.tx)<{ terms: unknown }[]>`select terms from staffing.offer_revisions where id = ${p.acceptedRevisionId}`)[0];
    const terms = offerTermsSchema.safeParse(rev?.terms);
    return ok({
      placementId: p.id, status: p.status, title: terms.success ? terms.data.engagement.title : '', sectorLabel: terms.success ? terms.data.engagement.sectorLabel : '',
      lockedRate: { amountMinor: p.lockedRateMinor, currency: p.currency }, rateUnit: p.rateUnit as 'hour', noticeDays: p.noticeDays, startOn: p.startOn, timeZone: p.timeZone, readyAt: p.readyAt,
      steps: steps.map((s) => ({ kind: s.kind, stepGroup: s.stepGroup, status: s.status, lockedReasonKey: s.lockedReasonKey, isPaid: s.isPaid, estimateMinSeconds: s.estimateMinSeconds, estimateMaxSeconds: s.estimateMaxSeconds, reusedFromOn: s.reusedFromOn, dueAt: s.dueAt, completedAt: s.completedAt })),
      summary: onboardingSummary(steps),
    });
  },
});
