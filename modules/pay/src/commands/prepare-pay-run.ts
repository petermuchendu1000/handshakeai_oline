/**
 * pay.PreparePayRun (17 §4.3; A-16, A-17): builds or refreshes the draft run for a cycle — selects payable lines,
 * groups items, names exclusions and exceptions, computes funding and `inputs_sha256`, starts SLA-PAY-RUN. The
 * balances per provider account and the FX rows come from the Workflow (provider adapters); unknown balances make
 * funding `blocking`. Not consequential (the DRs are recorded when exceptions are resolved and at approval).
 */
import { PayPayRunPrepared } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { canPrepareRuns } from '../domain/authz';
import { newId, q } from '../infra/db';
import { getRun, insertItem, insertRun, runForCycle, setRunDraft, upsertException } from '../infra/runs';
import { guarded, payFail } from './_shared';
import { prepareRun } from './_runs';

const uuid = z.uuid();
const balance = z.object({ providerAccountId: uuid, availableMinor: z.string().regex(/^(0|[1-9][0-9]*)$/) });

export const PreparePayRun = defineCommand({
  name: 'pay.PreparePayRun',
  input: z.object({ cycleId: uuid, balances: z.array(balance).default([]) }),
  output: z.object({ payRunId: uuid, inputsSha256: z.string(), itemCount: z.number().int(), blockingExceptions: z.number().int() }),
  consequential: false,
  authorize: (actor) => canPrepareRuns(actor),
  handler: (ctx, input) =>
    guarded<{ payRunId: string; inputsSha256: string; itemCount: number; blockingExceptions: number }>(async () => {
      const cyc = await q(ctx.tx)<{ id: string; cutoff_at: Date; send_not_before_at: Date }[]>`select id, cutoff_at, send_not_before_at from pay.pay_cycles where id = ${input.cycleId}`;
      const c = cyc[0];
      if (!c) return payFail('notFound', { reason: 'cycle' });
      const existing = await runForCycle(ctx.tx, input.cycleId);
      if (existing && ['approved', 'sending', 'sent', 'partially_failed', 'settled'].includes(existing.status)) return payFail('transitionInvalid', { status: existing.status });
      const sendAt = c.send_not_before_at.toISOString();
      const available = new Map(input.balances.map((b) => [b.providerAccountId, BigInt(b.availableMinor)]));
      const runId = existing?.id ?? newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        const plan = await prepareRun(ctx, w, { cutoffAt: c.cutoff_at.toISOString(), sendAt, practitionerIds: null, available });
        if (!plan.ok) return plan;
        if (!existing) await insertRun(w, { id: runId, kind: 'scheduled', cycleId: input.cycleId, adHocPurpose: null, scheduledPayOn: c.send_not_before_at.toISOString().slice(0, 10), sendNotBeforeAt: sendAt });
        const itemIds: (string | null)[] = [];
        for (const item of plan.value.items) {
          const id = await insertItem(w, { id: newId(ctx.now), payRunId: runId, practitionerId: item.practitionerId, payoutMethodId: item.payoutMethodId, providerAccountId: item.providerAccountId, currency: item.currency, creditMinor: item.creditMinor, debitMinor: item.debitMinor, netMinor: item.netMinor, lineCount: item.lines.length, status: item.status, exclusionReason: item.exclusionReason });
          itemIds.push(id);
        }
        for (const e of plan.value.exceptions) {
          const payRunItemId = e.payRunItemIndex === null ? null : itemIds[e.payRunItemIndex] ?? null;
          await upsertException(w, { payRunId: runId, payRunItemId, payLineId: e.payLineId, exceptionType: e.exceptionType, severity: e.severity });
        }
        await setRunDraft(w, runId, { inputsSha256: plan.value.inputsSha256, checks: plan.value.checks, funding: plan.value.funding, totals: plan.value.totals, itemCount: plan.value.items.filter((i) => i.status === 'proposed').length, preparedAt: ctx.now });
        const run = await getRun(w, runId);
        const shortfall = plan.value.funding.some((f) => f.covered !== true);
        const e = await ctx.emit(PayPayRunPrepared, { pay_run_id: formatTypedId('run', runId), exceptions: plan.value.exceptions.length, ...(shortfall ? { funding_shortfall: true } : {}) }, { aggregateId: runId });
        if (!e.ok) return e;
        return ok({ payRunId: runId, inputsSha256: plan.value.inputsSha256, itemCount: run?.checks['proposedItems'] as number ?? 0, blockingExceptions: plan.value.exceptions.filter((x) => x.severity === 'blocking').length });
      });
    }),
});
