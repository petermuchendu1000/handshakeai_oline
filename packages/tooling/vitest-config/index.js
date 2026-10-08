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
    },
  });
}
