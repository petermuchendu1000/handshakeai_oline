import { pantheons } from '@pantheons/eslint-config';

export default [
  ...pantheons({ packageKind: 'shared' }),
  {
    // The withActor tests assert the exact role statements withActor issues.
    files: ['test/with-actor.test.ts'],
    rules: { 'pantheons/no-set-role-outside-db': 'off' },
  },
];
