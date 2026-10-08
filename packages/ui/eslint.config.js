// @ts-check
import js from '@eslint/js';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['node_modules/**', 'preview/dist/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  jsxA11y.flatConfigs.strict,
  {
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-console': 'error',
    },
  },
  {
    files: ['scripts/**', 'preview/**'],
    rules: { 'no-console': 'off' },
  },
  {
    // Tests, the gallery and the harness index fixed sample data they define themselves.
    files: ['test/**', 'preview/**', 'src/gallery/**'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
