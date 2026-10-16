// @ts-check
/**
 * dependency-cruiser rules of 33 §2.5 (boundary layer B3). Rule names are stable because the test-ID
 * registry maps some of them to commitment tests.
 *
 * Every rule here matches on **paths**. A restriction that names a *symbol* cannot be written as one —
 * `packages/contracts/src/<schema>/` is five generated files and no path is named after an export — and
 * belongs in layer B4 instead (ADR-0039). Two such rules used to live here and both were wrong:
 * `pay-independent-of-invoicing` matched paths that never existed and so could not fail, and
 * `record-no-pay` could not express its one exception and flagged the two edges REC-3 mandates. They are
 * now `pantheons/pay-independent-of-invoicing` and `pantheons/record-no-pay` in
 * `packages/tooling/eslint-plugin-pantheons`, under the same names, which keeps the registry's mapping
 * (pantheons/pay-independent-of-invoicing → pay.c5.pay_independent_of_invoice).
 *
 * 33 §2.2 places this file at the repository root as `.dependency-cruiser.cjs`; the root is owned by
 * the repository scaffold, so it lives here and the root file should be a one-line re-export:
 *   module.exports = require('./tooling/arch/dependency-cruiser.cjs');
 * Run from the repository root: `pnpm --filter @pantheons/arch deps` (paths below are root-relative).
 */
const MODULES = 'iam|profile|vetting|labs|staffing|work|quality|pay|standing|record|ledger|delivery|comms|content|support|ops|platform';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-module-to-module',
      comment: 'A module imports only @pantheons/contracts/<schema>, never another module package (00 §2, ADR-0026).',
      severity: 'error',
      from: { path: '^modules/([^/]+)/' },
      to: { path: `^modules/(${MODULES})/`, pathNot: '^modules/$1/' },
    },
    {
      name: 'module-no-adapters-no-ui',
      comment: 'Ports are injected; modules never import adapters, UI, Next.js or React (33 §2.3).',
      severity: 'error',
      from: { path: '^modules/' },
      to: { path: ['^packages/(adapters|ui)/', '(^|/)node_modules/(next|react|react-dom)/'] },
    },
    {
      name: 'domain-is-pure',
      comment: 'Pure domain code: no infra, database, Supabase, Next.js or Node built-ins (00 §2).',
      severity: 'error',
      from: { path: '^modules/[^/]+/src/domain/' },
      to: {
        path: ['/infra/', '^packages/db/', '(^|/)node_modules/(postgres|@supabase/[^/]+|next)/'],
      },
    },
    {
      name: 'domain-no-node-builtins',
      severity: 'error',
      from: { path: '^modules/[^/]+/src/domain/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'contracts-are-leaf',
      comment: 'Contracts depend only on the kernel (types) and zod (33 §2.3).',
      severity: 'error',
      from: { path: '^packages/contracts/' },
      to: { path: ['^modules/', '^packages/(db|adapters|observability|ui)/'] },
    },
    {
      name: 'kernel-has-no-io',
      comment: 'The kernel depends on zod only (33 §2.3).',
      severity: 'error',
      from: { path: '^packages/kernel/src/' },
      to: { path: ['^modules/', '^packages/(?!kernel/)', '(^|/)node_modules/(?!zod/)'] },
    },
    {
      name: 'kernel-no-node-builtins',
      severity: 'error',
      from: { path: '^packages/kernel/src/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'jobs-worker-thin',
      comment: 'The jobs Worker imports only @pantheons/platform/worker among modules (ADR-0020, 33 §2.3).',
      severity: 'error',
      from: { path: '^apps/jobs/' },
      to: { path: '^modules/', pathNot: '^modules/platform/src/(worker|manifest)\\.ts$' },
    },
    {
      name: 'no-deep-module-import',
      comment:
        'Outside a module only its declared entry points may be imported: src/index.ts, platform worker.ts ' +
        '(ADR-0020), work client.ts (ADR-0040). 33 §2.5 B2. Each extra entry point is named here rather than ' +
        'matched by a glob, so adding one is a decision with an ADR, not a filename convention.',
      severity: 'error',
      from: { path: '^(apps|packages)/' },
      to: { path: '^modules/[^/]+/src/', pathNot: '^modules/[^/]+/src/index\\.ts$|^modules/platform/src/worker\\.ts$|^modules/work/src/client\\.ts$' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'provider-sdks-in-adapters',
      comment: 'Provider SDKs only in @pantheons/adapters or a module infra/ folder; @sentry/* also in observability (33 §2.5).',
      severity: 'error',
      from: { pathNot: '^packages/adapters/|^modules/[^/]+/src/infra/' },
      to: { path: '(^|/)node_modules/(stripe|@anthropic-ai/sdk|posthog-[^/]+|resend)/' },
    },
    {
      name: 'sentry-sdk-in-observability-or-adapters',
      severity: 'error',
      from: { pathNot: '^packages/(adapters|observability)/|^modules/[^/]+/src/infra/' },
      to: { path: '(^|/)node_modules/@sentry/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(node_modules|\\.turbo|\\.next|\\.open-next|dist|coverage)/' },
    tsPreCompilationDeps: true,
    combinedDependencies: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.d.ts', '.js', '.mjs', '.cjs', '.json'],
      mainFields: ['module', 'main', 'types'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
