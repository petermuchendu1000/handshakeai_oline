import { pantheons } from './src/index.js';

export default [
  ...pantheons({ packageKind: 'tooling' }),
  {
    // Rule fixtures in the config tests contain the strings the rules ban.
    files: ['test/**'],
    rules: { 'pantheons/no-set-role-outside-db': 'off' },
  },
];
