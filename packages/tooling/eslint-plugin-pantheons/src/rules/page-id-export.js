// @ts-check
/**
 * pantheons/page-id-export (00 §2, 33 §2.5): every Next.js `app/**\/page.tsx` exports
 * `pageId`, a string literal naming a blueprint page ID (design_research/blueprint/00_README.md).
 */
import { BLUEPRINT_PAGE_IDS } from '../page-ids.generated.js';
import { normalisePath } from '../util.js';

const PAGE_FILE = /(^|\/)app\/(.+\/)?page\.(t|j)sx?$/;

/**
 * @param {import('estree').Program} program
 * @returns {{ node: import('estree').Node, value: string | null } | null}
 */
function findPageIdExport(program) {
  for (const statement of program.body) {
    if (statement.type !== 'ExportNamedDeclaration') continue;
    const declaration = statement.declaration;
    if (declaration && declaration.type === 'VariableDeclaration') {
      for (const declarator of declaration.declarations) {
        if (declarator.id.type === 'Identifier' && declarator.id.name === 'pageId') {
          const init = declarator.init;
          if (init && init.type === 'Literal' && typeof init.value === 'string') {
            return { node: init, value: init.value };
          }
          // `export const pageId = 'E-41' as const` (TSAsExpression is not in estree types)
          const expression = /** @type {{ type: string, expression?: import('estree').Node } | null | undefined} */ (init);
          if (expression && expression.type === 'TSAsExpression' && expression.expression?.type === 'Literal' && typeof expression.expression.value === 'string') {
            return { node: expression.expression, value: expression.expression.value };
          }
          return { node: declarator, value: null };
        }
      }
    }
    for (const specifier of statement.specifiers) {
      if (specifier.exported.type === 'Identifier' && specifier.exported.name === 'pageId') {
        return { node: specifier, value: null };
      }
    }
  }
  return null;
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Every app page exports pageId with a blueprint page ID' },
    schema: [
      {
        type: 'object',
        properties: { pageIds: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      missing: "Pages must `export const pageId = '<blueprint ID>'` (00 §2).",
      notLiteral: 'pageId must be a string literal so the blueprint coverage check can read it.',
      unknown: "pageId '{{value}}' is not a blueprint page ID (design_research/blueprint/00_README.md).",
    },
  },
  create(context) {
    if (!PAGE_FILE.test(normalisePath(context.filename))) return {};
    const options = /** @type {{ pageIds?: string[] } | undefined} */ (context.options[0]);
    const known = new Set(options?.pageIds ?? BLUEPRINT_PAGE_IDS);
    return {
      Program(program) {
        const found = findPageIdExport(program);
        if (!found) {
          context.report({ node: program, messageId: 'missing' });
          return;
        }
        if (found.value === null) {
          context.report({ node: found.node, messageId: 'notLiteral' });
          return;
        }
        if (!known.has(found.value)) {
          context.report({ node: found.node, messageId: 'unknown', data: { value: found.value } });
        }
      },
    };
  },
};

export default rule;
