import { pantheons } from '@pantheons/eslint-config';

export default [...pantheons({ packageKind: 'shared' }), { files: ['src/cli.ts', 'bin/**'], rules: { 'pantheons/no-console': 'off' } }];
