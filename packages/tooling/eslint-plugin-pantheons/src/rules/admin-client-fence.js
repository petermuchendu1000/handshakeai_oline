// @ts-check
/**
 * pantheons/admin-client-fence (33 §2.5, 30 §4.6 item 3, ADR-0016): the Supabase admin key names and
 * the Supabase client constructor may appear only in the AuthAdminPort and StorageAdminPort adapters.
 * Adapters are recognised by file name (`auth-admin-port.*`, `storage-admin-port.*`) so the rule does
 * not depend on which package hosts them.
 */
import { pathMatchesAny, staticText } from '../util.js';

const ADMIN_KEY_NAMES = ['SUPABASE_AUTH_ADMIN_KEY', 'SUPABASE_STORAGE_ADMIN_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
const DEFAULT_ALLOW = ['/auth-admin-port.', '/storage-admin-port.'];
const SUPABASE_MODULES = ['@supabase/supabase-js', '@supabase/auth-js', '@supabase/storage-js'];

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Fence the Supabase admin keys and client constructor into the two admin ports' },
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      keyName: '{{name}} may only be read inside AuthAdminPort or StorageAdminPort (ADR-0016).',
      constructor: 'The Supabase client may only be constructed inside AuthAdminPort or StorageAdminPort (ADR-0016).',
      authAdmin: '`.auth.admin` may only be used inside AuthAdminPort (ADR-0016).',
    },
  },
  create(context) {
    const options = /** @type {{ allow?: string[] } | undefined} */ (context.options[0]);
    if (pathMatchesAny(context.filename, options?.allow ?? DEFAULT_ALLOW)) return {};
    /** @param {import('estree').Node} node @param {string} text */
    const checkText = (node, text) => {
      const name = ADMIN_KEY_NAMES.find((key) => text.includes(key));
      if (name) context.report({ node, messageId: 'keyName', data: { name } });
    };
    return {
      Identifier(node) {
        checkText(node, node.name);
      },
      Literal(node) {
        const text = staticText(node);
        if (text !== null) checkText(node, text);
      },
      TemplateLiteral(node) {
        const text = staticText(node);
        if (text !== null) checkText(node, text);
      },
      ImportDeclaration(node) {
        if (typeof node.source.value !== 'string' || !SUPABASE_MODULES.includes(node.source.value)) return;
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportSpecifier' && specifier.imported.type === 'Identifier' && specifier.imported.name === 'createClient') {
            context.report({ node: specifier, messageId: 'constructor' });
          }
        }
      },
      MemberExpression(node) {
        if (
          !node.computed &&
          node.property.type === 'Identifier' &&
          node.property.name === 'admin' &&
          node.object.type === 'MemberExpression' &&
          !node.object.computed &&
          node.object.property.type === 'Identifier' &&
          node.object.property.name === 'auth'
        ) {
          context.report({ node, messageId: 'authAdmin' });
        }
      },
    };
  },
};

export default rule;
