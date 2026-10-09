/**
 * record.RequestPromotionCalibration (19 §3.5 submitted → calibration_pending): for an application whose criteria
 * version requires calibration. Emits `record.promotion.submitted` with `requires_calibration` and the attempt number;
 * 16 starts the paid `referee_calibration` round (no cross-module command, R-058).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { findApplication, findCriteria, updateApplication } from '../infra/levels';
import { emitSubmitted, nextAttemptNo } from './_ops/applications';
import { fail, isAnySystem } from './_support';

export const RequestPromotionCalibration = defineCommand({
  name: 'record.RequestPromotionCalibration',
  input: z.object({ applicationId: z.uuid() }),
  output: z.object({ applicationId: z.uuid(), attemptNo: z.number().int() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const app = await findApplication(ctx.tx, input.applicationId);
    if (!app) return fail(RECORD_ERRORS.notFound);
    const criteria = await findCriteria(ctx.tx, app.criteria_version_id);
    if (!criteria?.requires_calibration) return fail(RECORD_ERRORS.notApplicationLevel);
    if (app.status === 'calibration_pending') return ok({ applicationId: app.id, attemptNo: await nextAttemptNo(ctx.tx, app.id) - 1 });
    const attemptNo = await nextAttemptNo(ctx.tx, app.id);
    return ctx.asWriter('record', async (w) => {
      const updated = await updateApplication(w, app.id, ['submitted'], { status: 'calibration_pending' });
      if (!updated) return fail(RECORD_ERRORS.conflict);
      const emitted = await emitSubmitted(ctx, updated, true, attemptNo);
      if (!emitted.ok) return emitted;
      return ok({ applicationId: app.id, attemptNo });
    });
  },
});
