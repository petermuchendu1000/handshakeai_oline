/**
 * pay.EnsurePayee (17 §3.11, §5.1; on `profile.work_authorisation.declared` and E-33's first visit): the payee from the
 * declared pay country and the rail table's contracting entity (C20). A changed country updates the payee; the
 * practitioner sets up a new method if the rail changes (17 §10.2).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer, isPractitioner } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { entityForCountry, getPayee, insertPayee, railsForCountry, updatePayeeCountry } from '../infra/payees';
import { guarded, payFail } from './_shared';
import { payCountryOf } from './_payees';

export const EnsurePayee = defineCommand({
  name: 'pay.EnsurePayee',
  input: z.object({ practitionerId: z.uuid(), countryCode: z.string().regex(/^[A-Z]{2}$/).nullable().default(null) }),
  output: z.object({ payeeId: z.uuid(), created: z.boolean(), countryCode: z.string() }),
  consequential: false,
  errors: [PAY_ERRORS.noContractingEntity.code],
  authorize: (actor, input) => isPayJobOrConsumer(actor) || (isPractitioner(actor) && actor.practitionerId === input.practitionerId),
  handler: (ctx, input) =>
    guarded(async () => {
      const country = input.countryCode ?? (await payCountryOf(ctx, input.practitionerId));
      if (country === null) return payFail('noContractingEntity', { reason: 'no_declared_country' });
      return ctx.asWriter('pay', async (w) => {
        const entity = await entityForCountry(w, country);
        if (entity === null) return payFail('noContractingEntity', { countryCode: country });
        const existing = await getPayee(w, input.practitionerId);
        if (existing) {
          if (existing.countryCode !== country) await updatePayeeCountry(w, input.practitionerId, country, entity.id);
          return ok({ payeeId: existing.id, created: false, countryCode: country });
        }
        const rails = await railsForCountry(w, country);
        const currency = rails[0]?.sourceCurrency ?? entity.baseCurrency;
        const id = await insertPayee(w, { practitionerId: input.practitionerId, contractingEntityId: entity.id, countryCode: country, contractCurrency: currency });
        return ok({ payeeId: id, created: true, countryCode: country });
      });
    }),
});
