import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Two test sets, one config, selected by `PANTHEONS_TEST_SET`.
 *
 * - unset (default, `test:unit`) — unit tests (`test/**`) and the content tests
 *   (`content/test/**`: copy gates, banned words, raw numbers, placeholders, schemas, and the
 *   marketing route group's pure helpers). `test/journeys/**` is excluded.
 * - `journeys` (`test:journeys`) — only `test/journeys/**`: the journey and hand-off suites of
 *   `32` §12.3 and `33` §7.9.
 *
 * The split is a memory budget, not a preference. The journey suites import
 * `src/server/composition.ts`, which loads all seventeen modules (~13 s and several hundred MB of
 * heap). `test:unit` runs in the same `verify` job as `apps/web#typecheck`, which has been
 * OOM-killed there (exit 137), so the journey suites get their own process and their own CI step
 * instead of sharing that budget.
 *
 * `server-only` is aliased so that a test may import a file from `src/server/` at all — see
 * `test/_server-only.ts` for why the package throws under a plain Node resolver.
 */
const journeys = process.env['PANTHEONS_TEST_SET'] === 'journeys';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./test/_server-only.ts', import.meta.url)),
    },
  },
  test: {
    include: journeys ? ['test/journeys/**/*.test.ts'] : ['test/**/*.test.ts', 'content/test/**/*.test.ts'],
    exclude: journeys ? ['**/node_modules/**', '**/dist/**'] : ['**/node_modules/**', '**/dist/**', 'test/journeys/**'],
    environment: 'node',
  },
});
