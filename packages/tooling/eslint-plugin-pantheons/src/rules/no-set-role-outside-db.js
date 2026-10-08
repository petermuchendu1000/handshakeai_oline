// @ts-check
/**
 * pantheons/no-set-role-outside-db (33 §2.5, 30 §4.5, ADR-0016): the strings `set role` and
 * `set local role` may appear only in @pantheons/db's withActor/asWriter implementation.
 */
import { pathMatchesAny, staticText } from '../util.js';

const SET_ROLE = /\bset\s+(?:local\s+|session\s+)?role\b/i;
const DEFAULT_ALLOW = ['packages/db/src/with-actor.ts'];

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Only @pantheons/db withActor/asWriter may issue SET ROLE' },
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      setRole:
        'SET [LOCAL] ROLE may only be issued by @pantheons/db withActor/asWriter (30 §4.5, ADR-0016).',
    },
  },
  create(context) {
    const options = /** @type {{ allow?: string[] } | undefined} */ (context.options[0]);
    if (pathMatchesAny(context.filename, options?.allow ?? DEFAULT_ALLOW)) return {};
    /** @param {import('estree').Node} node */
    const check = (node) => {
      const text = staticText(node);
      if (text !== null && SET_ROLE.test(text)) context.report({ node, messageId: 'setRole' });
    };
    return { Literal: check, TemplateLiteral: check };
  },
};

export default rule;
