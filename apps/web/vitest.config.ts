import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Unit tests (`test/**`) and the content tests (`content/test/**`: copy gates, banned words,
 * raw numbers, placeholders, schemas, and the marketing route group's pure helpers).
 *
 * `server-only` is aliased so that a test may import a file from `src/server/` at all — see
 * `test/_server-only.ts` for why the package throws under a plain Node resolver.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./test/_server-only.ts', import.meta.url)),
    },
  },
  test: { include: ['test/**/*.test.ts', 'content/test/**/*.test.ts'], environment: 'node' },
});
