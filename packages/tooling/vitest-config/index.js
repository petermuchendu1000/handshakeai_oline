// @ts-check
/**
 * Shared Vitest preset for every Pantheons package (33 §7.1: L1 unit and L2 property tests).
 * Plain ESM JavaScript so Vitest can load it from a workspace symlink without a TypeScript loader;
 * type-checked through `checkJs` and described by index.d.ts.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const fastCheckSetup = fileURLToPath(new URL('./setup-fast-check.js', import.meta.url));

/**
 * Where a suite drops its machine-readable results, relative to the package root. `.enforcement/` is already
 * gitignored at the repository root, and the pattern has no leading slash, so it matches at every depth.
 */
export const ENFORCEMENT_DIR = '.enforcement';

/**
 * The Vitest (Jest-compatible) JSON report every suite writes, which is the only form
 * `tooling/release/src/enforcement.ts` `parseVitest` reads (33 §7.2 "Reporting to A-27").
 *
 * WHY HERE AND NOT IN A COMMAND LINE: `pnpm turbo run test:unit test:prop test:contract` fans out over ~20
 * packages, each running its own Vitest; setting the reporter once in the preset is the only place that covers
 * every one of them. `tooling/release/src/cli-collect.ts` then merges the files into the single `--vitest` file
 * the reporter takes.
 *
 * WHY THE FILE NAME CARRIES THE TASK: `test:unit`, `test:prop` and `test:contract` all load this same
 * `vitest.config.js` (they differ only in the path filter on the command line), so one fixed name would make the
 * last task overwrite the evidence of the first — `test:prop` would erase `test:unit`'s file, and the unit-only
 * controls with it. pnpm (and Turborepo, which runs each script through pnpm — measured) sets
 * `npm_lifecycle_event` to the script name, so that is the discriminator; a bare `vitest run` with no script
 * falls back to the layer the config belongs to.
 *
 * IT IS UNCONDITIONAL, not behind an environment variable, on purpose: a variable that is set in CI and unset
 * locally is not part of the Turborepo task hash, so a locally-cached `test:unit` would replay as a cache hit
 * with no results file and CI would report no coverage for a suite that passed. `turbo.json` declares
 * `.enforcement/**` as an output of each test task so the cache carries the evidence with the verdict.
 *
 * @param {string} fallbackTask
 * @returns {import('vitest/node').TestProjectConfiguration['test']['reporters']}
 */
function enforcementReporters(fallbackTask) {
  const task = (process.env['npm_lifecycle_event'] ?? fallbackTask).replace(/[^A-Za-z0-9]+/g, '-');
  return ['default', ['json', { outputFile: `${ENFORCEMENT_DIR}/vitest-${task}.json` }]];
}

/**
 * @param {import('./index.d.ts').UnitConfigOptions} [options]
 */
export function unitConfig(options = {}) {
  return defineConfig({
    test: {
      environment: 'node',
      include: options.include ?? ['test/**/*.test.ts', 'src/**/*.test.ts'],
      exclude: ['**/node_modules/**', '**/*.int.test.ts'],
      setupFiles: [fastCheckSetup, ...(options.setupFiles ?? [])],
      passWithNoTests: true,
      restoreMocks: true,
      reporters: enforcementReporters('unit'),
    },
  });
}

/** Integration tests against real Postgres (33 §7.6); run by `test:int`, never by `test:unit`. */
export function integrationConfig() {
  return defineConfig({
    test: {
      environment: 'node',
      include: ['test/**/*.int.test.ts'],
      setupFiles: [fastCheckSetup],
      passWithNoTests: true,
      fileParallelism: true,
      sequence: { concurrent: false },
      reporters: enforcementReporters('int'),
    },
  });
}
