/**
 * `a11y` — `@axe-core/playwright` with the WCAG 2.0/2.1/2.2 A and AA tags on every page the suite
 * visits: 0 violations (01 §3.7, 33 §7.9).
 *
 * One test per page rather than one loop, so a violation names the page in the report instead of
 * stopping the whole scan at the first one, and so the §7.11 coverage count is readable off the run.
 */
import { ANONYMOUS_READ_PAGES, SIGN_IN_PAGES, url } from '../../src/surfaces.js';
import { expect, test } from '../../src/fixtures.js';

for (const mvp of [...ANONYMOUS_READ_PAGES, ...SIGN_IN_PAGES]) {
  test(`e2e.a11y.wcag_aa: ${mvp.pageId} ${mvp.surface}${mvp.path}`, async ({ page, axe }) => {
    const response = await page.goto(url(mvp.surface, mvp.path));
    expect(response?.status(), `${mvp.pageId} ${mvp.path}`).toBe(200);
    const { violations } = await axe().analyze();
    expect(
      violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.map((n) => n.target.join(' ')),
      })),
      `axe violations on ${mvp.pageId} ${mvp.path}`,
    ).toEqual([]);
  });
}
