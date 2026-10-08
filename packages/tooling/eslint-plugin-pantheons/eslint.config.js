// Tooling packages lint with the shared config by relative path: depending on
// @pantheons/eslint-config here would make the tooling package graph cyclic (Turborepo rejects cycles).
import { pantheons } from '../eslint-config/src/index.js';

export default [
  ...pantheons({ packageKind: 'tooling' }),
  {
    // The rules and their tests necessarily contain the strings they ban, as patterns and fixtures.
    rules: { 'pantheons/no-set-role-outside-db': 'off', 'pantheons/admin-client-fence': 'off', 'pantheons/no-public-env': 'off' },
  },
];
