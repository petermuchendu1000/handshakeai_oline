/**
 * pay.SetupPayoutMethod (17 §4.13; E-33): a practitioner starts a payout method on an active rail for their payee
 * country. At most two methods; a new or replaced destination waits `pay.method_change_hold_hours` before it can
 * receive money (D-29). The provider onboarding call is made by the flow (rail port) and its payee token passed in.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { maskedHint } from '../domain/methods-tax';
import { newId } from '../infra/db';
import { insertMethod, methodsOf, railById } from '../infra/payees';
import { guarded, numberParam, payFail } from './_shared';

const uuid = z.uuid();

export const SetupPayoutMethod = defineCommand({
  name: 'pay.SetupPayoutMethod',
  input: z.object({ payRailId: uuid, priority: z.union([z.literal(1), z.literal(2)]).default(1), providerPayeeRef: z.string().regex(/^[A-Za-z0-9_-]{3,100}$/).nullable().default(null), displayHint: z.string().max(80).nullable().default(null) }),
  output: z.object({ payoutMethodId: uuid, eligibleFromAt: z.string() }),
  consequential: false,
  errors: [PAY_ERRORS.railNotAvailable.code],
  authorize: (actor) => isPractitioner(actor),
  handler: (ctx, input) =>
    guarded<{ payoutMethodId: string; eligibleFromAt: string }>(async () => {
      const practitionerId = ctx.actor.kind === 'practitioner' ? ctx.actor.practitionerId : undefined;
      if (!practitionerId) return payFail('forbidden');
      const rail = await railById(ctx.tx, input.payRailId);
      if (!rail || rail.status !== 'active') return payFail('railNotAvailable');
      const existing = (await methodsOf(ctx.tx, [practitionerId])).filter((m) => m.status !== 'removed');
      if (existing.length >= 2) return payFail('validation', { reason: 'max_two_methods' });
      if (existing.some((m) => m.priority === input.priority)) return payFail('validation', { reason: 'priority_taken' });
      const holdHours = await numberParam(ctx, 'pay.method_change_hold_hours');
      if (!holdHours.ok) return holdHours;
      const eligibleFromAt = new Date(Date.parse(ctx.now) + holdHours.value * 3_600_000).toISOString();
      const methodId = newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        await insertMethod(w, { id: methodId, practitionerId, payRailId: input.payRailId, providerAccountId: rail.providerAccountId, providerPayeeRef: input.providerPayeeRef, displayHint: input.displayHint ? maskedHint(input.displayHint, rail.rail, rail.payoutCurrency) : null, payoutCurrency: rail.payoutCurrency, priority: input.priority, changedAt: ctx.now, eligibleFromAt });
        await ctx.recordAudit({ action: 'create', objectType: 'payout_method', objectId: methodId, subjectPractitionerId: practitionerId });
        return ok({ payoutMethodId: methodId, eligibleFromAt });
      });
    }),
});
