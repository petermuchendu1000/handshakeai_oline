import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Runs axe-core with the WCAG 2.0/2.1/2.2 A and AA rules. Colour contrast is checked by
 * scripts/check-contrast.ts and in a real browser by preview/screenshot.ts (jsdom has no
 * layout); `region` is off for fragments rendered outside a page.
 */
export async function expectNoAxeViolations(
  container: Element,
  options: { page?: boolean } = {},
): Promise<void> {
  const result = await axe.run(container, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
    },
    rules: {
      'color-contrast': { enabled: false },
      region: { enabled: options.page === true },
      'landmark-one-main': { enabled: options.page === true },
      'page-has-heading-one': { enabled: options.page === true },
    },
  });
  const summary = result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`,
  );
  expect(summary).toEqual([]);
}
