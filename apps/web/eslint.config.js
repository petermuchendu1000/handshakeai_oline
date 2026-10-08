// @ts-check
import { pantheons } from '@pantheons/eslint-config';

export default [
  ...pantheons({
    packageKind: 'shared',
    ignores: ['.next/**', '.open-next/**', '.wrangler/**', 'next-env.d.ts', 'cloudflare-env.d.ts'],
  }),
  {
    // The JSON logger is the app's only console caller until @pantheons/observability exists.
    files: ['src/server/log.ts'],
    rules: { 'pantheons/no-console': 'off' },
  },
];
