// @ts-check
/**
 * pantheons/no-public-env (33 §2.5, DV5 "build once, promote the same artefact"):
 * `process.env.NEXT_PUBLIC_*` is banned; public configuration is served at runtime (33 §4.3).
 */

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Ban build-time NEXT_PUBLIC_ environment variables' },
    schema: [],
    messages: {
      publicEnv: 'process.env.{{name}} bakes configuration into the bundle; serve public config at runtime (33 §4.3, DV5).',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        const object = node.object;
        if (
          object.type !== 'MemberExpression' ||
          object.computed ||
          object.object.type !== 'Identifier' ||
          object.object.name !== 'process' ||
          object.property.type !== 'Identifier' ||
          object.property.name !== 'env'
        ) {
          return;
        }
        /** @type {string | null} */
        let name = null;
        if (!node.computed && node.property.type === 'Identifier') name = node.property.name;
        if (node.computed && node.property.type === 'Literal' && typeof node.property.value === 'string') {
          name = node.property.value;
        }
        if (name !== null && name.startsWith('NEXT_PUBLIC_')) {
          context.report({ node, messageId: 'publicEnv', data: { name } });
        }
      },
    };
  },
};

export default rule;
