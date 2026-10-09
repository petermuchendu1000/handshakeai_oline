import { defineConfig } from 'vitest/config';

/**
 * Content tests (copy gates, banned words, raw numbers, placeholders, schemas) and the
 * marketing route group's pure helpers. Run: `npx vitest run --config content/vitest.config.ts`
 * from apps/web. Kept separate because apps/web/vitest.config.ts includes `test/**` only.
 */
export default defineConfig({
  test: {
    root: new URL('..', import.meta.url).pathname,
    include: ['content/test/**/*.test.ts'],
    environment: 'node',
  },
});
