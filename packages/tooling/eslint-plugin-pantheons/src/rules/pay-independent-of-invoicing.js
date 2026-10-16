// @ts-check
/**
 * pantheons/pay-independent-of-invoicing (33 §2.5 layer B4) — test ID
 * `pay.c5.pay_independent_of_invoice` (C5; PAY-I19 "the `pay` module imports nothing from 13's
 * invoicing surface, module-boundary lint"; `13` L19 "17 subscribes to no `labs.invoice.*` event
 * and calls no billing query"; 17 §2291 "pay never consumes … or any receivable state").
 *
 * L19 has three halves and each needs a different mechanism:
 *
 * 1. **Imports** — this rule: module 17 may not name any of 13's invoicing or billing symbols from
 *    `@pantheons/contracts/labs`. The symbol names below are the real exports of
 *    `packages/contracts/src/labs/{descriptors,events}.ts`; `index.ts` re-exports all of them from
 *    one barrel, which is why the dependency-cruiser rule this replaces could never fire: it matched
 *    the *paths* `packages/contracts/src/labs/(invoices|billing)`, and no such path has ever existed
 *    (ADR-0039).
 * 2. **Calls** — this rule: the registry resolves a cross-module query by *name*, so a billing query
 *    can be called from a string with no import at all. The three billing query names are banned as
 *    literals anywhere in module 17, as are the `labs.invoice.*` and `labs.billing_account.*` event
 *    types, which no import would show either.
 * 3. **Subscriptions** — module-graph check 7 (`tooling/arch/src/checks.ts`), which reads 17's
 *    manifest and already rejects any consumed event whose type starts `labs.invoice.`.
 */
import { isModuleSource, moduleSource, moduleSymbols, pathMatchesAny, staticText } from '../util.js';

const DEFAULT_FROM = ['/modules/pay/'];
const DEFAULT_SOURCE = '@pantheons/contracts/labs';

/**
 * 13's invoicing and billing exports, verified against `packages/contracts/src/labs/` on
 * 16 October 2026: three query descriptors and four events. `invoiceRow` is module-private.
 * 13's invoice and billing *commands* (`labs.IssueInvoice`, `labs.SetBillingAccount`, …) are names
 * inside the `commandNames` array, not separate exports, so there is no symbol for 17 to import.
 */
const DEFAULT_SYMBOLS = [
  'GetBillingSummary',
  'GetInvoice',
  'ListInvoices',
  'LabsBillingAccountChanged',
  'LabsInvoiceIssued',
  'LabsInvoiceOverdue',
  'LabsInvoicePaid',
];

/** The query names of those descriptors (`labs.ListInvoices`, `labs.GetInvoice`, `labs.GetBillingSummary`). */
const DEFAULT_QUERY_NAMES = ['labs.GetBillingSummary', 'labs.GetInvoice', 'labs.ListInvoices'];

/** Receivable-state event families: `labs.invoice.issued|overdue|paid` and `labs.billing_account.changed`. */
const DEFAULT_EVENT_PREFIXES = ['labs.invoice.', 'labs.billing_account.'];

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: "Module 17 never reads 13's invoicing or billing surface (C5, PAY-I19)" },
    schema: [
      {
        type: 'object',
        properties: {
          from: { type: 'array', items: { type: 'string' } },
          source: { type: 'string' },
          symbols: { type: 'array', items: { type: 'string' } },
          queryNames: { type: 'array', items: { type: 'string' } },
          eventPrefixes: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      invoiceSymbol:
        "`{{name}}` is part of 13's invoicing surface and may not be imported by module 17: practitioner pay never depends on invoice status (C5, PAY-I19, `13` L19).",
      invoiceQueryName:
        'Module 17 may not call the billing query `{{name}}`: practitioner pay never depends on invoice status (C5, PAY-I19, `13` L19).',
      invoiceEventType:
        'Module 17 may not name the receivable-state event `{{name}}`: practitioner pay never depends on invoice status (C5, PAY-I19, `13` L19).',
      wildcardImport:
        "Import `{{source}}` by name: a namespace import or `export *` hides whether module 17 touches 13's invoicing surface (C5, PAY-I19, `13` L19).",
    },
  },
  create(context) {
    const options =
      /** @type {{ from?: string[], source?: string, symbols?: string[], queryNames?: string[], eventPrefixes?: string[] } | undefined} */ (
        context.options[0]
      );
    const from = options?.from ?? DEFAULT_FROM;
    const source = options?.source ?? DEFAULT_SOURCE;
    const symbols = options?.symbols ?? DEFAULT_SYMBOLS;
    const queryNames = options?.queryNames ?? DEFAULT_QUERY_NAMES;
    const eventPrefixes = options?.eventPrefixes ?? DEFAULT_EVENT_PREFIXES;
    if (!pathMatchesAny(context.filename, from)) return {};
    /** @param {import('estree').ImportDeclaration | import('estree').ExportNamedDeclaration | import('estree').ExportAllDeclaration} node */
    const checkImport = (node) => {
      const specifier = moduleSource(node);
      if (specifier === null || !isModuleSource(specifier, source)) return;
      const { wildcard, named } = moduleSymbols(node);
      if (wildcard) context.report({ node: wildcard, messageId: 'wildcardImport', data: { source } });
      for (const symbol of named) {
        if (!symbols.includes(symbol.name)) continue;
        context.report({ node: symbol.node, messageId: 'invoiceSymbol', data: { name: symbol.name } });
      }
    };
    /** @param {import('estree').Node} node */
    const checkText = (node) => {
      const text = staticText(node);
      if (text === null) return;
      if (queryNames.includes(text)) {
        context.report({ node, messageId: 'invoiceQueryName', data: { name: text } });
        return;
      }
      const prefix = eventPrefixes.find((p) => text.startsWith(p));
      if (prefix !== undefined) context.report({ node, messageId: 'invoiceEventType', data: { name: text } });
    };
    return {
      ImportDeclaration: checkImport,
      ExportNamedDeclaration: checkImport,
      ExportAllDeclaration: checkImport,
      Literal: checkText,
      TemplateLiteral: checkText,
    };
  },
};

export default rule;
