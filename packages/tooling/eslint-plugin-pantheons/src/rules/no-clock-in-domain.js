// @ts-check
/**
 * pantheons/no-clock-in-domain (33 §2.5, §7.3): `Date.now()`, `new Date()` without an argument and
 * `Math.random()` are banned in `src/domain/**`. Domain code receives time from an injected Clock
 * and randomness from a seeded PRNG, which keeps property tests deterministic.
 */
import { normalisePath } from '../util.js';

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Ban ambient clocks and randomness in pure domain code' },
    schema: [
      {
        type: 'object',
        properties: { domainPathFragment: { type: 'string' } },
        additionalProperties: false,
      },
    ],
    messages: {
      dateNow: 'Date.now() is not allowed in domain code: inject a Clock (33 §7.3).',
      newDate: 'new Date() without an argument is not allowed in domain code: inject a Clock (33 §7.3).',
      mathRandom: 'Math.random() is not allowed in domain code: inject a seeded PRNG (33 §7.3).',
    },
  },
  create(context) {
    const options = /** @type {{ domainPathFragment?: string } | undefined} */ (context.options[0]);
    const fragment = options?.domainPathFragment ?? '/src/domain/';
    if (!normalisePath(context.filename).includes(fragment)) return {};
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== 'MemberExpression' || callee.computed) return;
        if (callee.object.type !== 'Identifier' || callee.property.type !== 'Identifier') return;
        if (callee.object.name === 'Date' && callee.property.name === 'now') {
          context.report({ node, messageId: 'dateNow' });
        }
        if (callee.object.name === 'Math' && callee.property.name === 'random') {
          context.report({ node, messageId: 'mathRandom' });
        }
      },
      NewExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'Date' && node.arguments.length === 0) {
          context.report({ node, messageId: 'newDate' });
        }
      },
    };
  },
};

export default rule;
