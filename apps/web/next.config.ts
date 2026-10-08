import type { NextConfig } from 'next';
import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';

/**
 * Workspace packages are just-in-time internal packages (TypeScript source, no build step;
 * 33 §2.6), so Next transpiles them. The list is `@pantheons/*` expanded; packages that do not
 * exist yet are listed so adding one needs no config change.
 */
const nextConfig: NextConfig = {
  transpilePackages: [
    '@pantheons/contracts',
    '@pantheons/kernel',
    '@pantheons/db',
    '@pantheons/adapters',
    '@pantheons/observability',
    '@pantheons/ui',
    '@pantheons/lexicon',
    '@pantheons/iam',
    '@pantheons/profile',
    '@pantheons/vetting',
    '@pantheons/labs',
    '@pantheons/staffing',
    '@pantheons/work',
    '@pantheons/quality',
    '@pantheons/pay',
    '@pantheons/standing',
    '@pantheons/record',
    '@pantheons/ledger',
    '@pantheons/delivery',
    '@pantheons/comms',
    '@pantheons/content',
    '@pantheons/support',
    '@pantheons/ops',
    '@pantheons/platform',
  ],
  poweredByHeader: false,
  // `next dev` would otherwise write AGENTS.md / CLAUDE.md into the app (Next 16 agent rules).
  agentRules: false,
  reactStrictMode: true,
};

export default nextConfig;

// Bindings (R2, service bindings, vars) available to `next dev` through Wrangler's platform proxy.
initOpenNextCloudflareForDev({ environment: 'local' });
