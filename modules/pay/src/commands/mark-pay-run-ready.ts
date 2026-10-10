/**
 * pay.MarkPayRunReady (17 §4.3; A-17): a finance preparer (a person, never the system) marks a draft run ready for
 * approval. The database refuses while any blocking run or reconciliation exception is open, and binds `ready_by`
 * and `inputs_sha256` so approval reviews exactly these inputs. Not consequential (the DR is at approval).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinancePreparer } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { q } from '../infra/db';
import { getRun } from '../infra/runs';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const MarkPayRunReady = defineCommand({
  name: 'pay.MarkPayRunReady',
  input: z.object({ payRunId: uuid }),
  output: z.object({ payRunId: uuid, inputsSha256: z.string() }),
  consequential: false,
  errors: [PAY_ERRORS.runHasBlockingExceptions.code, PAY_ERRORS.transitionInvalid.code],
  authorize: (actor) => isFinancePreparer(actor),
  handler: (ctx, input) =>
    guarded<{ payRunId: string; inputsSha256: string }>(async () => {
      const run = await getRun(ctx.tx, input.payRunId);
      if (!run) return payFail('notFound');
      if (run.status !== 'draft' && run.status !== 'late') return payFail('transitionInvalid', { status: run.status });
      if (run.inputsSha256 === null) return payFail('transitionInvalid', { reason: 'not_prepared' });
      return ctx.asWriter('pay', async (w) => {
        await q(w)`update pay.pay_runs set status = 'ready', ready_by = ${ctx.actor.userId}, ready_at = ${ctx.now}::timestamptz where id = ${run.id} and status in ('draft','late')`;
        await ctx.recordAudit({ action: 'edit', objectType: 'pay_run', objectId: run.id });
        return ok({ payRunId: run.id, inputsSha256: run.inputsSha256 as string });
      });
    }),
});
