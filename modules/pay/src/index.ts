/**
 * @pantheons/pay: module 17 (Pay & Payouts). Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/pay, never this package.
 *
 * The composition root wires `commands`, `queries`, `subscribers`, `jobs` and `flags`, and builds the payout runtime
 * (RailResolver with the Stripe Connect / Stripe Global Payouts / Wise adapters and the FakeRail default, the ECB FX
 * port, the age sealer and the object store) for the flows and the webhook routes.
 */
import 'server-only';
export { manifest } from './manifest';
export * from './registry';
export { PAY_ERRORS } from './domain/errors';
export type { PayoutRail, RailResolver, FxReferencePort, SensitiveObjectSealer, PayObjectStore } from './domain/ports';
export { RailUnavailableError, WebhookSignatureError } from './domain/ports';
export { FakeRail } from './infra/rails/fake-rail';
export { StripeConnectRail } from './infra/rails/stripe-connect';
export { StripeGlobalPayoutsRail } from './infra/rails/stripe-global-payouts';
export { WiseRail } from './infra/rails/wise';
export { makeRailResolver } from './infra/rails/resolver';
export { EcbFxPort } from './infra/fx/ecb';
export { AgeSealer } from './infra/seal/age-sealer';
export type { PayRuntime } from './flows/runtime';
/**
 * The one command a Server Action runs directly rather than through a flow (E-32 "Open a pay query"); every other
 * write from a page goes through the flows below. [added by the web-integration owner: `registry.ts` exports only
 * the `commands` array, which a Server Action cannot name a definition from with its input type intact.]
 */
export { OpenPayDispute } from './commands/open-pay-dispute';
export { submitTaxFormFlow } from './flows/tax-form';
export { setupPayoutMethodFlow } from './flows/setup-method';
export { executePayoutFlow } from './flows/payout';
export { pollPayouts, reconcileProviderAccounts, resolveUnknownPayouts, runDuePayouts, snapshotFxRates, syncPayeeStatus, type JobRunSummary } from './flows/job-flows';
export { handleStripeWebhook, handleWiseWebhook } from './flows/webhooks';
