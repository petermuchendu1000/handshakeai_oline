/**
 * Stand-in for the `server-only` marker package under Vitest (33 §7.1). `server-only` resolves to a module that
 * THROWS unless the resolver sets React's `react-server` condition, which Next.js sets and a plain Node test run
 * does not — so importing any file in `src/server/` from a unit test fails before its first line runs. Next's own
 * build is unaffected: this alias exists only in `vitest.config.ts`.
 *
 * Adding the `react-server` condition instead would also change how `react` itself resolves, which is a different
 * build than the one these tests are about.
 */
export {};
