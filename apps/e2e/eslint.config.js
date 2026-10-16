// @ts-check
import { pantheons } from '@pantheons/eslint-config';

export default [
  // The Playwright HTML reporter and trace output are build artefacts (both are in .gitignore).
  ...pantheons({ packageKind: 'tooling', ignores: ['playwright-report/**', 'test-results/**'] }),
];
