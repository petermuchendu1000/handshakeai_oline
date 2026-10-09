/**
 * staffing.PublishExpectedWait (14 §5.1; A-05, M-19, E-05, E-19, W-07; C7, I-4). The published wait is never
 * shorter than the computed one (check constraint and domain rule); staff may only lengthen it, with a reason and
 * DR `INTAKE/publish_wait`. The system publishes the computed wait daily (job `staffing.publish_expected_waits`).
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPanelExpectedWaitPublished } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { either, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { publishedWait } from '../domain/intake';
import { auditFor, hashReason, readNumber } from '../infra/db';
import { findPanel, insertWaitPublication, lastPublication } from '../infra/panels-repo';
import { staffCan } from '../infra/scope';
import { computedWaitFor } from './_waits';
import { decide } from './_shared';

export const PublishExpectedWait = defineCommand({
  name: 'staffing.PublishExpectedWait',
  input: z.object({
    panelId: z.uuid(),
    publishedExpectedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    reasoning: z.string().trim().min(1).max(4000).nullable().default(null),
  }),
  output: z.object({ publicationId: z.uuid().nullable(), computedExpectedOn: z.string().nullable(), publishedExpectedOn: z.string().nullable() }),
  // Conditional DR (14 §2.2 `decision_record_id`: "DR only when staff lengthens the published wait").
  consequential: false,
  commitments: ['C7'],
  errors: [STAFFING_ERRORS.publishedWaitShorter.code],
  authorize: either(staff('supply_ops'), isSystemActor),
  handler: async (ctx, input) => {
    const isStaff = ctx.actor.kind === 'staff';
    if (isStaff && !(await staffCan(ctx.tx, 'panels:configure'))) return fail(STAFFING_ERRORS.forbidden);
    const panel = await findPanel(ctx.tx, input.panelId);
    if (!panel) return fail(STAFFING_ERRORS.notFound);
    const horizon = await readNumber(ctx, 'C7.forecast_horizon_weeks');
    if (!horizon.ok) return horizon;
    const computed = await computedWaitFor(ctx, panel);
    if (input.publishedExpectedOn !== null && computed !== null && input.publishedExpectedOn < computed) {
      return fail({ ...STAFFING_ERRORS.publishedWaitShorter, details: { computedExpectedOn: computed } });
    }
    const lengthened = isStaff && input.publishedExpectedOn !== null && input.publishedExpectedOn !== computed;
    if (lengthened && input.reasoning === null) return fail({ ...STAFFING_ERRORS.validation, details: { field: 'reasoning' } });
    const published = isStaff ? publishedWait(computed, input.publishedExpectedOn) : publishedWait(computed, null);
    const last = await lastPublication(ctx.tx, panel.id);
    if (last && last.computed === computed && last.published === published) return ok({ publicationId: null, computedExpectedOn: computed, publishedExpectedOn: published });
    let drId: string | null = null;
    if (lengthened) {
      const dr = await decide(ctx, {
        action: 'INTAKE/publish_wait', reasoning: input.reasoning as string, subject: { type: 'panel', id: panel.id }, commitments: ['C7'],
        facts: { computed_expected_on: computed, published_expected_on: published },
      });
      if (!dr.ok) return dr;
      drId = dr.value;
    }
    return ctx.asWriter('staffing', async (w) => {
      const reasonSha256 = published !== computed && input.reasoning !== null ? await hashReason(w, input.reasoning) : published !== computed ? await hashReason(w, 'computed wait unavailable; previous publication kept') : null;
      const id = await insertWaitPublication(w, { panelId: panel.id, computed, published, horizonWeeks: horizon.value, reasonSha256, actorKind: isStaff ? 'staff' : 'system', decisionRecordId: drId });
      if (isStaff) await auditFor(ctx)(w, { action: 'edit', objectType: 'panel', objectId: panel.id, details: { published_expected_on: published } });
      if (published !== null && computed !== null) {
        const e = await ctx.emit(StaffingPanelExpectedWaitPublished, { panel_id: formatTypedId('pnl', panel.id), published_expected_on: published, computed_expected_on: computed }, { aggregateId: panel.id });
        if (!e.ok) return e;
      }
      return ok({ publicationId: id, computedExpectedOn: computed, publishedExpectedOn: published });
    });
  },
});
