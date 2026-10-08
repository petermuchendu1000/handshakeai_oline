// @ts-check
/**
 * eslint-plugin-pantheons: the custom rules of 33 §2.5 (boundary layer B4) that are checkable now.
 * Rules still to come with their subjects: no-literal-ui-strings (catalogues), consequential-has-dr
 * (type-assisted), no-free-text-log (enforced by the LogFields type today), flag-registered (flags.ts).
 */
import adminClientFence from './rules/admin-client-fence.js';
import noClockInDomain from './rules/no-clock-in-domain.js';
import noConsole from './rules/no-console.js';
import noPublicEnv from './rules/no-public-env.js';
import noSetRoleOutsideDb from './rules/no-set-role-outside-db.js';
import pageIdExport from './rules/page-id-export.js';

/** @type {import('eslint').ESLint.Plugin} */
const plugin = {
  meta: { name: 'eslint-plugin-pantheons', version: '0.0.0' },
  rules: {
    'admin-client-fence': adminClientFence,
    'no-clock-in-domain': noClockInDomain,
    'no-console': noConsole,
    'no-public-env': noPublicEnv,
    'no-set-role-outside-db': noSetRoleOutsideDb,
    'page-id-export': pageIdExport,
  },
};

export default plugin;
