import { pantheons } from '@pantheons/eslint-config';

// test/e2e holds a Node CLI script (Playwright against `next dev`, local keys only) that seeds its own fixtures
// through psql, including the `set local role writer_platform` a deletion receipt must be written under (26 §6.2),
// so the module rules do not apply to it — as in `modules/iam/eslint.config.js`.
export default pantheons({ packageKind: 'module', ignores: ['test/e2e/**'] });
