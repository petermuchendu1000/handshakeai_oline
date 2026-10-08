// @ts-check
import { pantheons } from '@pantheons/eslint-config';

export default [
  ...pantheons({ packageKind: 'shared', ignores: ['.wrangler/**', 'dist/**', 'worker-configuration.d.ts'] }),
  {
    // The JSON logger is the Worker's only console caller until @pantheons/observability exists.
    files: ['src/log.ts'],
    rules: { 'pantheons/no-console': 'off' },
  },
];
