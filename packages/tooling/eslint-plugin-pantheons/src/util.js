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
