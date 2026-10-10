/**
 * RailResolver (17 §8; ADR-0004): picks the adapter for a provider account. The default is the FakeRail everywhere
 * (no Stripe/Wise credentials yet, 02 §3). `PAY_RAILS=live` switches to the real adapters, which read their secrets
 * from `secrets` by the account's `secrets_ref` (the integration owner supplies the secrets map from the environment).
 */
import type { PayoutRail, RailResolver } from '../../domain/ports';
import { FakeRail } from './fake-rail';
import { StripeConnectRail } from './stripe-connect';
import { StripeGlobalPayoutsRail } from './stripe-global-payouts';
import { WiseRail } from './wise';

export interface RailSecrets {
  /** Named by `provider_accounts.secrets_ref`; e.g. `{ api_key, webhook_secret, financial_account, connected_account, api_token, profile_id, public_key_pem }`. */
  get(secretsRef: string): Record<string, string> | undefined;
}

export function makeRailResolver(opts: { mode: 'fake' | 'live'; secrets?: RailSecrets }): RailResolver {
  return {
    forAccount(account): PayoutRail {
      if (opts.mode === 'fake') return new FakeRail(account.provider === 'stripe' ? (account.product === 'connect' ? 'stripe_connect' : 'stripe_global_payouts') : 'wise', account.product);
      const s = opts.secrets?.get(account.secretsRef) ?? {};
      if (account.provider === 'stripe' && account.product === 'connect') return new StripeConnectRail({ apiKey: s['api_key'] ?? '', webhookSecret: s['webhook_secret'] ?? '', ...(s['connected_account'] ? { connectedAccount: s['connected_account'] } : {}) });
      if (account.provider === 'stripe' && account.product === 'global_payouts') return new StripeGlobalPayoutsRail({ apiKey: s['api_key'] ?? '', webhookSecret: s['webhook_secret'] ?? '', financialAccount: s['financial_account'] ?? account.externalAccountRef });
      return new WiseRail({ apiToken: s['api_token'] ?? '', profileId: s['profile_id'] ?? account.externalAccountRef, publicKeyPem: s['public_key_pem'] ?? '', baseUrl: account.mode === 'test' ? 'https://api.sandbox.transferwise.tech' : 'https://api.wise.com' });
    },
  };
}
