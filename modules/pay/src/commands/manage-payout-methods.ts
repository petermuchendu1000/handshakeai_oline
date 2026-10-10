/**
 * Practitioner method management (17 §4.13; E-33): SetPrimaryPayoutMethod swaps priorities (a change, so the new
 * primary waits its hold); RemovePayoutMethod removes a method unless it is the only usable one while pay is owed
 * (PAY.LAST_METHOD_WITH_PAY_OWED). Destinations are never edited — a changed destination is a new method (the DB
 * guard enforces this), so a swap only moves priorities.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { accountBalance } from '../infra/journal';
import { methodById, methodsOf, updateMethod } from '../infra/payees';
import { guarded, numberParam, payFail } from './_shared';

const uuid = z.uuid();

export const SetPrimaryPayoutMethod = defineCommand({
  name: 'pay.SetPrimaryPayoutMethod',
  input: z.object({ payoutMethodId: uuid }),
  output: z.object({ payoutMethodId: uuid, eligibleFromAt: z.string() }),
  consequential: false,
  authorize: (actor) => isPractitioner(actor),
  handler: (ctx, input) =>
    guarded<{ payoutMethodId: string; eligibleFromAt: string }>(async () => {
      const practitionerId = ctx.actor.kind === 'practitioner' ? ctx.actor.practitionerId : undefined;
      const method = await methodById(ctx.tx, input.payoutMethodId);
      if (!method || method.practitionerId !== practitionerId) return payFail('notFound');
      if (method.status !== 'ready') return payFail('methodNotPublished', { reason: 'not_ready' });
      if (method.priority === 1) return ok({ payoutMethodId: method.id, eligibleFromAt: method.eligibleFromAt });
      const hold = await numberParam(ctx, 'pay.method_change_hold_hours');
      if (!hold.ok) return hold;
      const others = (await methodsOf(ctx.tx, [practitionerId as string])).filter((m) => m.status !== 'removed');
      const current = others.find((m) => m.priority === 1);
      const eligibleFromAt = new Date(Date.parse(ctx.now) + hold.value * 3_600_000).toISOString();
      return ctx.asWriter('pay', async (w) => {
        if (current) await updateMethod(w, current.id, { priority: 2 });
        await updateMethod(w, method.id, { priority: 1, changed_at: ctx.now, eligible_from_at: eligibleFromAt });
        await ctx.recordAudit({ action: 'edit', objectType: 'payout_method', objectId: method.id, subjectPractitionerId: practitionerId });
        return ok({ payoutMethodId: method.id, eligibleFromAt });
      });
    }),
});

export const RemovePayoutMethod = defineCommand({
  name: 'pay.RemovePayoutMethod',
  input: z.object({ payoutMethodId: uuid }),
  output: z.object({ payoutMethodId: uuid }),
  consequential: false,
  errors: [PAY_ERRORS.lastMethodWithPayOwed.code],
  authorize: (actor) => isPractitioner(actor),
  handler: (ctx, input) =>
    guarded<{ payoutMethodId: string }>(async () => {
      const practitionerId = ctx.actor.kind === 'practitioner' ? ctx.actor.practitionerId : undefined;
      const method = await methodById(ctx.tx, input.payoutMethodId);
      if (!method || method.practitionerId !== practitionerId) return payFail('notFound');
      if (method.status === 'removed') return ok({ payoutMethodId: method.id });
      const usable = (await methodsOf(ctx.tx, [practitionerId as string])).filter((m) => m.status !== 'removed' && m.id !== method.id && (m.status === 'ready' || m.status === 'verifying' || m.status === 'pending_setup'));
      if (usable.length === 0) {
        let owed = 0n;
        for (const code of ['2010', '2020', '2030', '2040'] as const) owed += await accountBalance(ctx.tx, code, method.payoutCurrency, { practitionerId: practitionerId as string });
        if (owed > 0n) return payFail('lastMethodWithPayOwed');
      }
      return ctx.asWriter('pay', async (w) => {
        await updateMethod(w, method.id, { status: 'removed', removed_at: ctx.now });
        await ctx.recordAudit({ action: 'edit', objectType: 'payout_method', objectId: method.id, subjectPractitionerId: practitionerId });
        return ok({ payoutMethodId: method.id });
      });
    }),
});
