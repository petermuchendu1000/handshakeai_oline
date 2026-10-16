// @ts-check
/**
 * Shared helpers for the Pantheons ESLint rules (33 §2.5, layer B4).
 */

/**
 * Normalises a file name to forward slashes so path rules work on every OS.
 * @param {string} filename
 * @returns {string}
 */
export function normalisePath(filename) {
  return filename.replaceAll('\\', '/');
}

/**
 * True when the file path contains any of the given path fragments.
 * @param {string} filename
 * @param {readonly string[]} fragments
 * @returns {boolean}
 */
export function pathMatchesAny(filename, fragments) {
  const path = normalisePath(filename);
  return fragments.some((fragment) => path.includes(fragment));
}

/**
 * Returns the static text of a string literal or a template literal without expressions;
 * the cooked quasis joined with a placeholder for a template literal with expressions.
 * @param {import('estree').Node} node
 * @returns {string | null}
 */
export function staticText(node) {
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral') {
    return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('${}');
  }
  return null;
}

/**
 * The module specifier of an `import`/`export … from` declaration, or null when it has no source
 * (a local `export const`, which names no other module).
 * @param {import('estree').ImportDeclaration | import('estree').ExportNamedDeclaration | import('estree').ExportAllDeclaration} node
 * @returns {string | null}
 */
export function moduleSource(node) {
  const source = node.source;
  if (!source || typeof source.value !== 'string') return null;
  return source.value;
}

/**
 * True when a module specifier is `source` itself or a path inside it, so a rule written for
 * `@pantheons/contracts/pay` also covers `@pantheons/contracts/pay/anything`.
 * @param {string} specifier
 * @param {string} source
 * @returns {boolean}
 */
export function isModuleSource(specifier, source) {
  return specifier === source || specifier.startsWith(`${source}/`);
}

/** @param {import('estree').Identifier | import('estree').Literal} id @returns {string} */
function specifierName(id) {
  return id.type === 'Identifier' ? id.name : String(id.value);
}

/**
 * The symbols a static `import`/`export … from` declaration takes from its source module.
 *
 * `named` lists each symbol under the name the *source* module exports it as (so
 * `import { A as B }` and `export { A as B } from` both report `A`), with the node to report.
 * `wildcard` is the node of an `import * as ns` or `export *`, which names no symbol at all and so
 * puts the source module's whole surface out of a symbol rule's reach — a rule that bans particular
 * symbols has to treat it as a violation rather than as nothing to check.
 *
 * @param {import('estree').ImportDeclaration | import('estree').ExportNamedDeclaration | import('estree').ExportAllDeclaration} node
 * @returns {{ wildcard: import('estree').Node | null, named: { node: import('estree').Node, name: string }[] }}
 */
export function moduleSymbols(node) {
  /** @type {{ wildcard: import('estree').Node | null, named: { node: import('estree').Node, name: string }[] }} */
  const out = { wildcard: null, named: [] };
  if (node.type === 'ExportAllDeclaration') {
    out.wildcard = node;
    return out;
  }
  if (node.type === 'ImportDeclaration') {
    for (const s of node.specifiers) {
      if (s.type === 'ImportNamespaceSpecifier') out.wildcard = s;
      else if (s.type === 'ImportDefaultSpecifier') out.named.push({ node: s, name: 'default' });
      else out.named.push({ node: s, name: specifierName(s.imported) });
    }
    return out;
  }
  for (const s of node.specifiers) out.named.push({ node: s, name: specifierName(s.local) });
  return out;
}
