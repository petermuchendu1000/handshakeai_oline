/**
 * EnsurePayee (17 §3.11): the payee row is created on the first accrual or the first visit to E-33, from the pay
 * country of 11's work-authorisation declaration and the rail table's contracting entity (C20). Pay never waits for
 * it: without a declared country the line still accrues and the payee is created later.
 */
import type { CommandContext } from '@pantheons/kernel';
import type { Tx } from '../infra/db';
import { entityForCountry, getPayee, insertPayee } from '../infra/payees';
import { ProfileGetWorkAuthorisation } from '../infra/upstream';

/**
 * The declared residence country, asked of 11 only when 17 has no payee yet — an accrual for a practitioner who
 * already has one needs no declaration at all. `null` whenever 11 cannot answer (including while the narrow query
 * is unregistered): the caller then accrues without a payee and creates it later, never on a guessed country.
 */
export async function payCountryOf(ctx: CommandContext, practitionerId: string): Promise<string | null> {
  if (await getPayee(ctx.tx, practitionerId)) return null;
  const r = await ctx.query(ProfileGetWorkAuthorisation, ctx.tx, { practitionerId });
  return r.ok ? r.value.residenceCountry : null;
}

/** Call `payCountryOf` before `asWriter` (other modules' queries run in the request role, never as writer_pay). */
export async function ensurePayeeFor(w: Tx, practitionerId: string, currency: string, countryCode: string | null): Promise<string | null> {
  const existing = await getPayee(w, practitionerId);
  if (existing) return existing.id;
  if (countryCode === null) return null;
  const entity = await entityForCountry(w, countryCode);
  if (entity === null) return null;
  return insertPayee(w, { practitionerId, contractingEntityId: entity.id, countryCode, contractCurrency: currency });
}
