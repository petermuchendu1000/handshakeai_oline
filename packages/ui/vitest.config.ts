import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    restoreMocks: true,
    // axe takes seconds per render on a loaded machine (the repo's builds run many packages at once). At the 5 s
    // default a run times out, and axe's global state then fails every later test in the file with "Axe is already
    // running" — a flake, not a finding. 30 s is still far below anything a real failure needs.
    testTimeout: 30_000,
  },
});
