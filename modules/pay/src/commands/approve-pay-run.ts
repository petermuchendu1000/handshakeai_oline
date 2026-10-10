/**
 * pay.ApprovePayRun (17 §4.4; C5, PAY-I11, two-person): the second person (finance_approver, not the preparer)
 * approves the reviewed run. In one transaction: items included, item lines written, line `included` events post the
 * JE 2020→2040 per line, statements published (statement before money, C5), DR PAY-RUN/approve with the second
 * approver, events `pay.pay_run.approved` and one `pay.statement.published` per practitioner. The database refuses a
 * stale `inputsSha256`, an approver equal to the preparer, and open blocking exceptions.
 */
import { PayPayRunApproved } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { orderForMove } from '../domain/posting-rules';
import { q } from '../infra/db';
import { getLines } from '../infra/lines';
import { getRun, insertItemLine, itemsOfRun, moveItem } from '../infra/runs';
import { appendLineEvent, guarded, lineForEvent, payFail, practitionerOfUser } from './_shared';
import { publishStatementsForRun } from './_statements';

const uuid = z.uuid();

export const ApprovePayRun = defineCommand({
  name: 'pay.ApprovePayRun',
  input: z.object({ payRunId: uuid, inputsSha256: z.string().regex(/^[0-9a-f]{64}$/), reasoning: z.string().min(10).max(4000), idempotencyKey: z.string().min(8).max(120) }),
  output: z.object({ payRunId: uuid, decisionRecordId: uuid, statementsPublished: z.number().int() }),
  consequential: true,
  reasonFamily: 'PAY-RUN',
  commitments: ['C5'],
  errors: [PAY_ERRORS.secondApproverRequired.code, PAY_ERRORS.runInputsChanged.code, PAY_ERRORS.runChecksFailed.code, PAY_ERRORS.runHasBlockingExceptions.code],
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded<{ payRunId: string; decisionRecordId: string; statementsPublished: number }>(async () => {
      const run = await getRun(ctx.tx, input.payRunId);
      if (!run) return payFail('notFound');
      if (run.status !== 'ready' && run.status !== 'late') return payFail('transitionInvalid', { status: run.status });
      if (run.readyBy === ctx.actor.userId) return payFail('secondApproverRequired');
      if ((await practitionerOfUser(ctx.tx, ctx.actor.userId)) !== null) return payFail('forbidden', { reason: 'own_pay' });
      if (run.inputsSha256 !== input.inputsSha256) return payFail('runInputsChanged');
      const items = (await itemsOfRun(ctx.tx, run.id)).filter((i) => i.status === 'proposed');
      if (items.length === 0) return payFail('runChecksFailed', { reason: 'no_payable_items' });

      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({
          action: 'PAY-RUN/approve', reasonCode: 'PAY-RUN/scheduled_run', reasoning: input.reasoning,
          subject: { type: 'pay_run', id: run.id }, commitments: ['C5'],
          ...(run.readyBy ? { secondApproverUserId: run.readyBy } : {}),
          facts: { inputs_sha256: input.inputsSha256, item_count: items.length, idempotency_key: input.idempotencyKey },
        });
        if (!dr.ok) return dr;
        const itemLineIds = new Map<string, string[]>();
        for (const item of items) {
          await moveItem(w, item.id, 'included');
          // The item's lines are its practitioner's payable lines in its currency that this plan grouped. They were
          // written to the run plan as the item's proposed lines; re-select the payable set deterministically.
          const payable = await q(w)<{ id: string }[]>`
            select s.pay_line_id as id from pay.pay_line_states s
             where s.practitioner_id = ${item.practitionerId} and s.currency = ${item.currency}
               and s.status in ('accepted','released','carried_forward')
               and not exists (select 1 from pay.pay_run_item_lines x join pay.pay_run_items i on i.id = x.pay_run_item_id where x.pay_line_id = s.pay_line_id and i.status not in ('failed','returned','excluded'))
             order by s.pay_line_id`;
          const lineRows = await getLines(w, payable.map((p) => p.id));
          const ordered = orderForMove(lineRows, 'included');
          const ids: string[] = [];
          for (const l of ordered) {
            const r = await appendLineEvent(ctx, w, lineForEvent(l), { event: 'included', idempotencyKey: `include:${run.id}:${l.id}`, payRunId: run.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
            if (!r.ok) return r;
            await insertItemLine(w, { payRunItemId: item.id, payLineId: l.id, amountMinor: l.amountMinor, direction: l.direction });
            ids.push(l.id);
          }
          itemLineIds.set(item.id, ids);
        }
        const included = await itemsOfRun(w, run.id);
        const published = await publishStatementsForRun(ctx, w, { id: run.id, kind: run.kind, cycleId: run.cycleId, scheduledPayOn: run.scheduledPayOn }, included, itemLineIds);
        if (!published.ok) return published;
        await q(w)`update pay.pay_runs set status = 'approved', approved_by = ${ctx.actor.userId}, approved_at = ${ctx.now}::timestamptz, approval_dr_id = ${toUuid(dr.value.decisionRecordId)} where id = ${run.id} and status in ('ready','late')`;
        await ctx.recordAudit({ action: 'publish', objectType: 'pay_run', objectId: run.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        const totals = (run.totals as { currency: string; amountMinor: string }[]) ?? [];
        const e = await ctx.emit(PayPayRunApproved, { pay_run_id: formatTypedId('run', run.id), dr_id: formatTypedId('dcr', toUuid(dr.value.decisionRecordId)), totals }, { aggregateId: run.id });
        if (!e.ok) return e;
        return ok({ payRunId: run.id, decisionRecordId: toUuid(dr.value.decisionRecordId), statementsPublished: published.value.statementIds.length });
      });
    }),
});
