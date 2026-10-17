/**
 * `smoke`, the marketing surface and the sign-in page of each shell.
 *
 * 33 §7.9 asks `smoke` for "each MVP surface loads for its persona; one golden action per surface".
 * This file covers what needs no persona: the public surface, and the one page of each shell that is
 * open to an anonymous visitor (S-01).
 *
 * M-01's golden action used to be its audience fork. The page is being rebuilt a section at a time
 * and is the hero alone today, so there is no action on it to assert: what the hero promises is a
 * standard, and the only thing the page can be held to is that it shows one and marks it as a
 * sample rather than a published verdict. The fork returns as a real action when the section that
 * needs it does.
 *
 * The persona golden actions (apply, open and submit a brief, review, approve a pay run as two staff,
 * publish a Standard release, accept a delivery) are in `personas.spec.ts`.
 *
 * Test IDs follow 33 §7.2: the title starts with the ID.
 */
import { ANONYMOUS_READ_PAGES, SIGN_IN_PAGES, url } from '../../src/surfaces.js';
import { expect, test } from '../../src/fixtures.js';

test.describe('M-01 home', () => {
  test('e2e.smoke.m01_home_renders_its_facts', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status(), 'M-01 must answer 200').toBe(200);

    await expect(page.locator('[data-page-id]')).toHaveAttribute('data-page-id', 'M-01');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Become the expert AI answers to.',
    );

    // The sample item is the page's whole claim to being evidence-led, and it is an invented
    // example, so CLAUDE.md principle "Never invent statistics" means it must say so on its face
    // rather than read as a published verdict. Assert the caveat, not just the card.
    const item = page.getByRole('figure', { name: 'What one piece of work looks like' });
    await expect(item).toBeVisible();
    await expect(item).toContainText('An example of the work. Not medical advice.');

    // Nothing on the page states a Ledger figure while the Ledger is unpublished. The hero's lede
    // is gated instead, and 23 §4.2 renders the pre-live variant until 25 says the commitment is
    // claimed, so a live promise here would be a gate that failed open.
    await expect(page.locator('[data-ledger-key]')).toHaveCount(0);
    await expect(page.locator('.pa-gate--prelive').first()).toBeVisible();
  });
});

test.describe('the public MVP read pages', () => {
  for (const mvp of ANONYMOUS_READ_PAGES) {
    test(`e2e.smoke.public_page_loads: ${mvp.pageId} ${mvp.path}`, async ({ page }) => {
      const response = await page.goto(url(mvp.surface, mvp.path));
      expect(response?.status(), `${mvp.pageId} ${mvp.path}`).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(mvp.heading);
    });
  }
});

test.describe('host to surface routing', () => {
  for (const mvp of SIGN_IN_PAGES) {
    test(`e2e.smoke.surface_sign_in_loads: ${mvp.surface} ${mvp.path}`, async ({ page }) => {
      const response = await page.goto(url(mvp.surface, mvp.path));
      expect(response?.status(), `${mvp.surface}${mvp.path}`).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(mvp.heading);
      await expect(page.getByLabel('Email address')).toBeVisible();
    });
  }

  /**
   * `apps/web/src/server/surface.ts`: "A request that names an internal shell segment directly is
   * refused on every host, so a shell is reachable only through its own host." Without this a shell
   * page would be served to whoever guessed the rewrite target.
   */
  test('e2e.smoke.internal_shell_segments_are_refused_on_every_host', async ({ page }) => {
    for (const path of ['/app-shell/home', '/labs-shell', '/ops-shell']) {
      for (const surface of ['marketing', 'app', 'labs', 'ops'] as const) {
        const response = await page.goto(url(surface, path));
        expect(response?.status(), `${surface} ${path} must not be served`).toBe(404);
      }
    }
  });
});
