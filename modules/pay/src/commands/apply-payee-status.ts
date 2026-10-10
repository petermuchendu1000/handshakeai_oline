/**
 * pay.ApplyPayeeStatus (17 §3.8, §4.13; ACL from the provider onboarding webhook): maps a provider's payee/account
 * status to the method machine (through `verifying`), stores the normalised requirement codes, and emits
 * `pay.payout_method.changed` / `.needs_attention` / `.ready`. Idempotent by provider event id.
 */
import { PayPayoutMethodChanged, PayPayoutMethodNeedsAttention, PayPayoutMethodReady } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { methodPath, normaliseRequirements, type MethodStatus } from '../domain/methods-tax';
import { methodById, methodByPayeeRef, updateMethod } from '../infra/payees';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
export const SYNC_PAYEE_STATUS_JOB = 'pay.sync_payee_status';

export const ApplyPayeeStatus = defineCommand({
  name: 'pay.ApplyPayeeStatus',
  input: z.object({ payoutMethodId: uuid.optional(), providerPayeeRef: z.string().optional(), providerStatus: z.enum(['pending', 'verifying', 'ready', 'needs_attention', 'disabled']), requirements: z.array(z.string()).max(50).default([]), statusReasonCode: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/).nullable().default(null), providerEventRef: z.string().max(200).nullable().default(null) }),
  output: z.object({ payoutMethodId: uuid, status: z.string() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, SYNC_PAYEE_STATUS_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ payoutMethodId: string; status: string }>(async () => {
      const method = input.payoutMethodId ? await methodById(ctx.tx, input.payoutMethodId) : input.providerPayeeRef ? await methodByPayeeRef(ctx.tx, input.providerPayeeRef) : null;
      if (!method) return payFail('notFound', { reason: 'method' });
      const path = methodPath(method.status as MethodStatus, input.providerStatus);
      const reqs = normaliseRequirements(input.requirements);
      return ctx.asWriter('pay', async (w) => {
        let status = method.status as string;
        for (const to of path) { await updateMethod(w, method.id, { status: to, provider_requirements: reqs, status_reason_code: input.statusReasonCode }); status = to; }
        if (path.length === 0 && (reqs.length > 0 || input.statusReasonCode)) await updateMethod(w, method.id, { provider_requirements: reqs, status_reason_code: input.statusReasonCode });
        await ctx.recordAudit({ action: 'edit', objectType: 'payout_method', objectId: method.id, subjectPractitionerId: method.practitionerId });
        const changed = await ctx.emit(PayPayoutMethodChanged, { payout_method_id: formatTypedId('pom', method.id), eligible_from_at: method.eligibleFromAt }, { aggregateId: method.id, subjectPractitionerId: method.practitionerId });
        if (!changed.ok) return changed;
        if (status === 'ready') { const e = await ctx.emit(PayPayoutMethodReady, { payout_method_id: formatTypedId('pom', method.id), practitioner_id: method.practitionerId }, { aggregateId: method.id, subjectPractitionerId: method.practitionerId }); if (!e.ok) return e; }
        if (status === 'needs_attention') { const e = await ctx.emit(PayPayoutMethodNeedsAttention, { payout_method_id: formatTypedId('pom', method.id), reason_code: input.statusReasonCode ?? 'details_required' }, { aggregateId: method.id, subjectPractitionerId: method.practitionerId }); if (!e.ok) return e; }
        return ok({ payoutMethodId: method.id, status });
      });
    }),
});
