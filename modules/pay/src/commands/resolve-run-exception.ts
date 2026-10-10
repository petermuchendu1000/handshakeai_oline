/**
 * pay.ResolveRunException (17 §4.3 item 5; A-17): a finance preparer resolves one open exception. `pay` and
 * `hold_for_review` record a DR (PAY-RUN); `exclude_carry` leaves the lines to wait; `explained` clears a warning.
 * Exceptions are never dropped (A-17): every open one is resolved before the run is ready.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinancePreparer } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { q } from '../infra/db';
import { getException, getRun, moveItem } from '../infra/runs';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const ResolveRunException = defineCommand({
  name: 'pay.ResolveRunException',
  input: z.object({ exceptionId: uuid, resolution: z.enum(['pay', 'hold_for_review', 'exclude_carry', 'explained']), note: z.string().max(1000).nullable().default(null), reasoning: z.string().min(10).max(4000).optional() }),
  output: z.object({ exceptionId: uuid, decisionRecordId: uuid.nullable() }),
  consequential: true,
  reasonFamily: 'PAY-RUN',
  errors: [PAY_ERRORS.transitionInvalid.code],
  authorize: (actor) => isFinancePreparer(actor),
  handler: (ctx, input) =>
    guarded<{ exceptionId: string; decisionRecordId: string | null }>(async () => {
      const ex = await getException(ctx.tx, input.exceptionId);
      if (!ex) return payFail('notFound');
      if (ex.status !== 'open') return payFail('transitionInvalid', { status: ex.status });
      const run = await getRun(ctx.tx, ex.payRunId);
      if (!run || ['approved', 'sending', 'sent', 'partially_failed', 'settled'].includes(run.status)) return payFail('runInputsChanged', { reason: 'run_past_review' });
      const needsDr = input.resolution === 'pay' || input.resolution === 'hold_for_review';
      if (needsDr && !input.reasoning) return payFail('validation', { reason: 'reasoning_required' });
      return ctx.asWriter('pay', async (w) => {
        let drId: string | null = null;
        if (needsDr) {
          const dr = await ctx.recordDecision({ action: 'PAY-RUN/exception', reasonCode: input.resolution === 'pay' ? 'PAY-RUN/exception_paid' : 'PAY-RUN/exception_held', reasoning: input.reasoning as string, subject: { type: 'pay_run_exception', id: ex.id }, commitments: ['C5'], facts: { resolution: input.resolution, exception_type: ex.exceptionType } });
          if (!dr.ok) return dr;
          drId = toUuid(dr.value.decisionRecordId);
        }
        await q(w)`update pay.pay_run_exceptions set status = 'resolved', resolution = ${input.resolution}, resolved_by = ${ctx.actor.userId}, resolved_at = ${ctx.now}::timestamptz, resolution_dr_id = ${drId}, resolution_note = ${input.note} where id = ${ex.id} and status = 'open'`;
        // exclude_carry excludes the item so its lines wait; pay/explained keep the proposed item.
        if (input.resolution === 'exclude_carry' && ex.payRunItemId) await moveItem(w, ex.payRunItemId, 'excluded');
        await ctx.recordAudit({ action: 'edit', objectType: 'pay_run_exception', objectId: ex.id, ...(drId ? { decisionRecordId: drId } : {}) });
        return ok({ exceptionId: ex.id, decisionRecordId: drId });
      });
    }),
});
