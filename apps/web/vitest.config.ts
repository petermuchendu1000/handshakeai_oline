import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Unit tests (`test/**`) and the content tests (`content/test/**`: copy gates, banned words,
 * raw numbers, placeholders, schemas, and the marketing route group's pure helpers).
 */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['test/**/*.test.ts', 'content/test/**/*.test.ts'], environment: 'node' },
});
