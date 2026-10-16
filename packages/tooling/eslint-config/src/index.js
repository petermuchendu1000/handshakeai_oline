// @ts-check
/**
 * @pantheons/eslint-config: the flat config every package uses (33 §2.5 layer B4).
 * typescript-eslint 8 on ESLint 9; eslint-plugin-pantheons rules scoped as 33 §2.5 describes.
 */
import js from '@eslint/js';
import pantheonsPlugin from 'eslint-plugin-pantheons';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * @param {import('./index.d.ts').PantheonsLintOptions} [options]
 * @returns {import('eslint').Linter.Config[]}
 */
export function pantheons(options = {}) {
  const kind = options.packageKind ?? 'shared';
  /** @type {import('eslint').Linter.Config[]} */
  const configs = [
    {
      ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/.turbo/**', '**/*.generated.json', ...(options.ignores ?? [])],
    },
    js.configs.recommended,
    .../** @type {import('eslint').Linter.Config[]} */ (tseslint.configs.recommended),
    {
      languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
        globals: { ...globals.es2021, ...globals.node },
      },
      plugins: { pantheons: pantheonsPlugin },
      rules: {
        'no-console': 'off',
        'pantheons/no-console': kind === 'observability' ? 'off' : 'error',
        'pantheons/no-public-env': 'error',
        'pantheons/no-set-role-outside-db': ['error', { allow: ['packages/db/src/with-actor.ts'] }],
        'pantheons/admin-client-fence': 'error',
        // Symbol-level module boundaries (33 §2.5; ADR-0039). Both scope themselves by path —
        // `modules/record/**` and `modules/pay/**` — and are no-ops everywhere else, so they are on
        // for every package rather than relying on each module's own config to opt in.
        'pantheons/record-no-pay': 'error',
        'pantheons/pay-independent-of-invoicing': 'error',
        '@typescript-eslint/consistent-type-imports': 'error',
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      },
    },
    {
      files: ['**/src/domain/**'],
      rules: { 'pantheons/no-clock-in-domain': 'error' },
    },
    {
      files: ['**/app/**/page.tsx', '**/app/**/page.ts', '**/app/**/page.jsx'],
      rules: { 'pantheons/page-id-export': 'error' },
    },
  ];
  if (kind === 'tooling' || kind === 'cli') {
    // Command-line tools print their report; they are not request or job code paths.
    configs.push({ rules: { 'pantheons/no-console': 'off' } });
  }
  return configs;
}

export default pantheons();
