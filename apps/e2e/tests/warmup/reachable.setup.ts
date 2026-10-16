/**
 * Setup project: every inventoried page compiles and answers 200 before any project asserts on it.
 *
 * Why this exists, measured rather than assumed. `next dev` compiles a route on its first request, and
 * a cold server being hit by several Playwright workers at once can answer 404 for a dynamic route it
 * is still compiling: M-19 (`/panels/[field]/notify`) answered 404 exactly once, on a fresh server
 * under two workers, and answers 200 every time on a warm one. That is a property of the dev server,
 * not of the product — so it is absorbed here, once, in a place that says so, rather than by making
 * every test tolerant of a 404. The tests themselves assert `toBe(200)` with no retry, and a page that
 * is genuinely missing fails here with its page ID and the status it kept returning.
 *
 * It is a `dependencies` project, not `globalSetup`, because a dependency is guaranteed to run after
 * the `webServer` is up.
 *
 * It is also the §7.11 coverage statement in executable form: if a page is in the inventory, this
 * fails until it is reachable.
 */
import { expect, test } from 'playwright/test';
import { ANONYMOUS_READ_PAGES, SIGN_IN_PAGES, url } from '../../src/surfaces.js';

test('e2e.setup.every_inventoried_page_answers_200', async ({ page }) => {
  const unreachable: string[] = [];
  for (const mvp of [...ANONYMOUS_READ_PAGES, ...SIGN_IN_PAGES]) {
    const target = url(mvp.surface, mvp.path);
    let last = 0;
    try {
      // Polling, not sleeping: re-request until it compiles, bounded (33 §7.9 "tests never sleep").
      await expect
        .poll(
          async () => {
            const response = await page.goto(target);
            last = response?.status() ?? 0;
            return last;
          },
          { timeout: 30_000, intervals: [250, 500, 1_000, 2_000] },
        )
        .toBe(200);
    } catch {
      unreachable.push(`${mvp.pageId} ${mvp.surface}${mvp.path} → ${last}`);
    }
  }
  expect(
    unreachable,
    'pages in the inventory that never answered 200; either the page is broken or it should not be in ' +
      'ANONYMOUS_READ_PAGES / SIGN_IN_PAGES (apps/e2e/src/surfaces.ts)',
  ).toEqual([]);
});
