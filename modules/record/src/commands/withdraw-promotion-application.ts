/** record.WithdrawPromotionApplication (19 §3.5): the owner withdraws before a decision; the clock stops; a paid round stays paid. */
import { RecordPromotionWithdrawn } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { findApplication, updateApplication } from '../infra/levels';
import { findClock, stopClock } from '../infra/platform';
import { fail, isPractitioner, ownPractitionerId, typed } from './_support';

export const WithdrawPromotionApplication = defineCommand({
  name: 'record.WithdrawPromotionApplication',
  input: z.object({ applicationId: z.uuid() }),
  output: z.object({ applicationId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.APPLICATION_ALREADY_DECIDED'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const app = await findApplication(ctx.tx, input.applicationId);
    if (!app || app.practitioner_id !== ownPractitionerId(ctx)) return fail(RECORD_ERRORS.notFound);
    const clock = app.sla_clock_id ? await findClock(ctx.tx, app.sla_clock_id) : null;
    return ctx.asWriter('record', async (w) => {
      const updated = await updateApplication(w, app.id, ['submitted', 'calibration_pending', 'under_review'], { status: 'withdrawn' });
      if (!updated) return fail(RECORD_ERRORS.applicationAlreadyDecided);
      if (clock && clock.status !== 'stopped') await stopClock(w, clock.id, 'withdrawn', ctx.actor.kind, ctx.actor.userId, ctx.actor.correlationId);
      const emitted = await ctx.emit(RecordPromotionWithdrawn, { application_id: typed.application(app.id) }, { aggregateId: app.id, subjectPractitionerId: app.practitioner_id });
      if (!emitted.ok) return emitted;
      return ok({ applicationId: app.id });
    });
  },
});
