/**
 * record.StartAnotherCalibrationRound (19 §3.5): after a round below threshold, the practitioner may retake while
 * rounds used < `C18.promotion_calibration_attempts_max`; 16 starts the next paid round from the re-emitted event.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { findApplication } from '../infra/levels';
import { emitSubmitted, nextAttemptNo } from './_ops/applications';
import { fail, isPractitioner, ownPractitionerId, param } from './_support';

export const StartAnotherCalibrationRound = defineCommand({
  name: 'record.StartAnotherCalibrationRound',
  input: z.object({ applicationId: z.uuid() }),
  output: z.object({ applicationId: z.uuid(), attemptNo: z.number().int() }),
  consequential: false,
  errors: ['RECORD.CALIBRATION_ATTEMPTS_EXHAUSTED'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const app = await findApplication(ctx.tx, input.applicationId);
    if (!app || app.practitioner_id !== ownPractitionerId(ctx)) return fail(RECORD_ERRORS.notFound);
    if (app.status !== 'calibration_pending' || app.calibration_round_id === null) return fail(RECORD_ERRORS.conflict);
    const max = await param(ctx, 'C18.promotion_calibration_attempts_max');
    if (!max.ok) return max;
    const attemptNo = await nextAttemptNo(ctx.tx, app.id);
    if (attemptNo > max.value) return fail(RECORD_ERRORS.calibrationAttemptsExhausted);
    return ctx.asWriter('record', async () => {
      const emitted = await emitSubmitted(ctx, app, true, attemptNo);
      if (!emitted.ok) return emitted;
      return ok({ applicationId: app.id, attemptNo });
    });
  },
});
