// @ts-check
/**
 * pantheons/no-console (33 §2.5, §8.2): `console.*` is allowed only inside @pantheons/observability,
 * whose logger is the single writer of structured log lines. The shared config turns this rule off
 * for that package only.
 */

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Only @pantheons/observability may call console.*' },
    schema: [],
    messages: {
      console: 'Use the @pantheons/observability logger instead of console.{{method}} (33 §8.2).',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (node.object.type !== 'Identifier' || node.object.name !== 'console') return;
        const scope = context.sourceCode.getScope(node);
        /** @type {import('eslint').Scope.Scope | null} */
        let current = scope;
        while (current) {
          const variable = current.set.get('console');
          if (variable && variable.defs.length > 0) return; // a local binding named console
          current = current.upper;
        }
        const method =
          node.property.type === 'Identifier' && !node.computed ? node.property.name : '<computed>';
        context.report({ node, messageId: 'console', data: { method } });
      },
    };
  },
};

export default rule;
