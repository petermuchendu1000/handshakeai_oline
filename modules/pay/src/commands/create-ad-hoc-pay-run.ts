/**
 * pay.CreateAdHocPayRun (17 §4.3, §5.1; A-16): a draft run outside the cycle schedule — hold releases, retries,
 * closure final pay, late remediation. Selects payable lines for the named practitioners (or all when none are
 * named), prices to the pay date offset from now. Not consequential.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { canPrepareRuns } from '../domain/authz';
import { addBusinessDays, WEEKDAYS_ONLY } from '../domain/schedule';
import { newId } from '../infra/db';
import { insertItem, insertRun, setRunDraft, upsertException } from '../infra/runs';
import { numberParam } from './_shared';
import { guarded } from './_shared';
import { prepareRun } from './_runs';

const uuid = z.uuid();

export const CreateAdHocPayRun = defineCommand({
  name: 'pay.CreateAdHocPayRun',
  input: z.object({ purpose: z.enum(['hold_release', 'retry', 'closure_final_pay', 'late_remediation']), practitionerIds: z.array(uuid).max(5000).default([]), balances: z.array(z.object({ providerAccountId: uuid, availableMinor: z.string().regex(/^(0|[1-9][0-9]*)$/) })).default([]) }),
  output: z.object({ payRunId: uuid, itemCount: z.number().int(), blockingExceptions: z.number().int() }),
  consequential: false,
  authorize: (actor) => canPrepareRuns(actor),
  handler: (ctx, input) =>
    guarded<{ payRunId: string; itemCount: number; blockingExceptions: number }>(async () => {
      const offset = await numberParam(ctx, 'pay.pay_day_offset_business_days');
      if (!offset.ok) return offset;
      const payOn = addBusinessDays(ctx.now.slice(0, 10), offset.value, WEEKDAYS_ONLY);
      const sendAt = `${payOn}T00:00:00.000Z`;
      const practitionerIds = input.practitionerIds.length > 0 ? input.practitionerIds : null;
      const available = new Map(input.balances.map((b) => [b.providerAccountId, BigInt(b.availableMinor)]));
      const runId = newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        const plan = await prepareRun(ctx, w, { cutoffAt: ctx.now, sendAt, practitionerIds, available, isClosureFinal: input.purpose === 'closure_final_pay' });
        if (!plan.ok) return plan;
        await insertRun(w, { id: runId, kind: 'ad_hoc', cycleId: null, adHocPurpose: input.purpose, scheduledPayOn: payOn, sendNotBeforeAt: sendAt });
        const itemIds: (string | null)[] = [];
        for (const item of plan.value.items) {
          itemIds.push(await insertItem(w, { id: newId(ctx.now), payRunId: runId, practitionerId: item.practitionerId, payoutMethodId: item.payoutMethodId, providerAccountId: item.providerAccountId, currency: item.currency, creditMinor: item.creditMinor, debitMinor: item.debitMinor, netMinor: item.netMinor, lineCount: item.lines.length, status: item.status, exclusionReason: item.exclusionReason }));
        }
        for (const e of plan.value.exceptions) await upsertException(w, { payRunId: runId, payRunItemId: e.payRunItemIndex === null ? null : itemIds[e.payRunItemIndex] ?? null, payLineId: e.payLineId, exceptionType: e.exceptionType, severity: e.severity });
        await setRunDraft(w, runId, { inputsSha256: plan.value.inputsSha256, checks: plan.value.checks, funding: plan.value.funding, totals: plan.value.totals, itemCount: plan.value.items.filter((i) => i.status === 'proposed').length, preparedAt: ctx.now });
        return ok({ payRunId: runId, itemCount: plan.value.items.filter((i) => i.status === 'proposed').length, blockingExceptions: plan.value.exceptions.filter((x) => x.severity === 'blocking').length });
      });
    }),
});
