/**
 * pay.ResolveUnknownPayout (17 §4.5): an attempt left `unknown` (or `submitting` past the lookup delay) is resolved
 * by the flow's lookup against the provider. Found → the provider's status is applied; definitively not found → the
 * attempt fails `retryable` (no money moved) and a retry or the next run picks the lines up.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getAttempt, updateAttempt } from '../infra/runs';
import { guarded, payFail } from './_shared';
import { applyResult } from './_payouts';

const uuid = z.uuid();
export const RESOLVE_UNKNOWN_JOB = 'pay.resolve_unknown_payouts';

export const ResolveUnknownPayout = defineCommand({
  name: 'pay.ResolveUnknownPayout',
  input: z.object({ payoutAttemptId: uuid, found: z.boolean(), to: z.enum(['submitted', 'in_transit', 'paid', 'failed']).default('submitted'), providerTransferRef: z.string().max(200).nullable().default(null), providerPayoutRef: z.string().max(200).nullable().default(null), occurredAt: z.string() }),
  output: z.object({ status: z.string() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RESOLVE_UNKNOWN_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ status: string }>(async () => {
      const attempt = await getAttempt(ctx.tx, input.payoutAttemptId);
      if (!attempt) return payFail('notFound');
      if (attempt.status !== 'unknown' && attempt.status !== 'submitting') return payFail('transitionInvalid', { status: attempt.status });
      return ctx.asWriter('pay', async (w) => {
        if (!input.found) {
          // The provider has no such object: fail retryable, no money moved. (submitting→failed or unknown→failed)
          await applyResult(ctx, w, attempt, { to: 'failed', source: 'reconciliation', providerEventRef: `resolve:${attempt.id}:notfound`, failureCode: 'provider_outage', occurredAt: input.occurredAt });
          return ok({ status: 'failed' });
        }
        // Record the unknown→submitted hop first when still submitting; applyResult walks the path from current.
        if (attempt.status === 'submitting') await updateAttempt(w, attempt.id, { status: 'unknown' });
        const r = await applyResult(ctx, w, { ...attempt, status: 'unknown' }, { to: input.to, source: 'reconciliation', providerEventRef: `resolve:${attempt.id}:${input.to}`, providerTransferRef: input.providerTransferRef, providerPayoutRef: input.providerPayoutRef, occurredAt: input.occurredAt });
        if (!r.ok) return r;
        return ok({ status: input.to });
      });
    }),
});
