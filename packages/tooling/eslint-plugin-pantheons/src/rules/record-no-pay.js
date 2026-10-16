// @ts-check
/**
 * pantheons/record-no-pay (33 §2.5 layer B4): the import half of `record.no_pay_on_record`
 * (19 REC-3). Facts never contain pay, so module 19 may name exactly two symbols from
 * `@pantheons/contracts/pay`:
 *
 * - `GetPublicPaySheet` — the published level ladder's pay steps (REC-3's P4 exception; 19 states
 *   17's text and never computes an amount, 19 §4.12).
 * - `PayRateMethodPublished` — the `pay.rate_method.published` event of that same exception, whose
 *   handler `onRateMethodPublished` only checks ladder coverage and revalidates E-38 and M-08.
 *   The *subscription* half is module-graph check 7's `REC3_LADDER_EXCEPTIONS`
 *   (`tooling/arch/src/checks.ts`); this rule is what stops any other pay symbol reaching 19's code.
 *
 * Rule name kept from the dependency-cruiser rule this replaces, because the test-ID registry maps
 * rule names to commitment tests (ADR-0039): a path matcher cannot express "except one symbol",
 * since `packages/contracts/src/pay/` is five generated files and no *path* is named after a symbol.
 */
import { isModuleSource, moduleSource, moduleSymbols, pathMatchesAny } from '../util.js';

const DEFAULT_FROM = ['/modules/record/'];
const DEFAULT_SOURCE = '@pantheons/contracts/pay';
const DEFAULT_ALLOW = ['GetPublicPaySheet', 'PayRateMethodPublished'];

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Module 19 imports only the REC-3 ladder exception from @pantheons/contracts/pay' },
    schema: [
      {
        type: 'object',
        properties: {
          from: { type: 'array', items: { type: 'string' } },
          source: { type: 'string' },
          allow: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      forbiddenSymbol:
        '`{{name}}` may not be imported from `{{source}}`: REC-3 keeps pay off the Practice Record. Only {{allowed}} are allowed (19 REC-3, `record.no_pay_on_record`).',
      wildcardImport:
        'Import `{{source}}` by name: a namespace import or `export *` hides which pay symbols this module uses, and REC-3 allows only {{allowed}} (19 REC-3, `record.no_pay_on_record`).',
    },
  },
  create(context) {
    const options = /** @type {{ from?: string[], source?: string, allow?: string[] } | undefined} */ (context.options[0]);
    const from = options?.from ?? DEFAULT_FROM;
    const source = options?.source ?? DEFAULT_SOURCE;
    const allow = options?.allow ?? DEFAULT_ALLOW;
    if (!pathMatchesAny(context.filename, from)) return {};
    const allowed = allow.map((name) => `\`${name}\``).join(' and ');
    /** @param {import('estree').ImportDeclaration | import('estree').ExportNamedDeclaration | import('estree').ExportAllDeclaration} node */
    const check = (node) => {
      const specifier = moduleSource(node);
      if (specifier === null || !isModuleSource(specifier, source)) return;
      const { wildcard, named } = moduleSymbols(node);
      if (wildcard) context.report({ node: wildcard, messageId: 'wildcardImport', data: { source, allowed } });
      for (const symbol of named) {
        if (allow.includes(symbol.name)) continue;
        context.report({ node: symbol.node, messageId: 'forbiddenSymbol', data: { name: symbol.name, source, allowed } });
      }
    };
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check };
  },
};

export default rule;
