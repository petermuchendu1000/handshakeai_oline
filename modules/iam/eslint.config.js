import { pantheons } from '@pantheons/eslint-config';

// test/e2e holds a Node CLI script (Playwright against `next dev`, local keys only); it prints its results and
// reads the local Supabase admin key for fixtures, so the module rules do not apply to it.
export default pantheons({ packageKind: 'module', ignores: ['test/e2e/**'] });
