/**
 * Payout-method setup flow (17 §4.13; E-33): the practitioner picks an active rail; the flow creates the provider
 * payee (adapter.onboard, outside any transaction) and records the method pending_setup with its token via
 * SetupPayoutMethod. Returns the hosted onboarding URL to redirect to.
 */
import { fail } from '@pantheons/kernel';
import type { ActorContext, Result } from '@pantheons/kernel';
import { SetupPayoutMethod } from '../commands/setup-payout-method';
import { ListRailsForCountry } from '@pantheons/contracts/pay';
import type { PayRuntime } from './runtime';

export async function setupPayoutMethodFlow(rt: PayRuntime, actor: ActorContext, input: { payRailId: string; countryCode: string; priority?: 1 | 2; practitionerRef: string; returnUrl: string; refreshUrl: string }): Promise<Result<{ payoutMethodId: string; hostedUrl: string }>> {
  const rails = await rt.query(ListRailsForCountry, actor, { countryCode: input.countryCode });
  if (!rails.ok) return rails;
  const rail = rails.value.find((r) => r.payRailId === input.payRailId && r.status === 'active');
  if (!rail) return fail({ code: 'PAY.RAIL_NOT_AVAILABLE', category: 'precondition' });
  // The provider account behind the rail is resolved by the composition; onboard happens outside a transaction.
  const accountId = (rail as unknown as { providerAccountId?: string }).providerAccountId;
  const account = accountId ? await rt.providerAccount(accountId) : null;
  if (!account) return fail({ code: 'PAY.RAIL_NOT_AVAILABLE', category: 'precondition' });
  const adapter = rt.rails.forAccount(account);
  const onboard = await adapter.onboard({ payeeId: crypto.randomUUID(), practitionerRef: input.practitionerRef, country: input.countryCode, currency: rail.payoutCurrency, returnUrl: input.returnUrl, refreshUrl: input.refreshUrl, idempotencyKey: `onb_${input.payRailId}_${input.practitionerRef}` });
  const r = await rt.command(SetupPayoutMethod, actor, { payRailId: input.payRailId, priority: input.priority ?? 1, providerPayeeRef: onboard.providerPayeeRef, displayHint: onboard.displayHint });
  return r.ok ? { ok: true, value: { payoutMethodId: r.value.payoutMethodId, hostedUrl: onboard.hostedUrl } } : r;
}
