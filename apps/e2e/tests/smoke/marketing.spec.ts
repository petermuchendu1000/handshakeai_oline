/**
 * `smoke` — the marketing surface and the sign-in page of each shell.
 *
 * 33 §7.9 asks `smoke` for "each MVP surface loads for its persona; one golden action per surface".
 * This file covers what needs no persona: the public surface, and the one page of each shell that is
 * open to an anonymous visitor (S-01). The golden action here is M-01's audience fork, which the page
 * implements as two links precisely so it works with JavaScript off (01 §3.5 AP8) — so the same action
 * is asserted again in the `js-off` project, and the two assertions together are the proof that the
 * fork is server-rendered rather than hydrated.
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
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Judgment, held to a standard.');

    // The proof panel is the page's whole claim to being evidence-led, and every figure in it is
    // pre-live: CLAUDE.md principle "Never invent statistics" and 23 §4.2's copy gates mean the page
    // must say "not yet published" rather than show a number. Assert the state, not just presence.
    const figures = page.locator('[data-ledger-key]');
    expect(await figures.count(), 'M-01 renders no Ledger figures').toBeGreaterThan(0);
    for (const figure of await figures.all()) {
      await expect(figure).toHaveAttribute('data-state', 'pre_live');
      await expect(figure).toContainText('Not yet published');
    }
  });

  test('e2e.smoke.m01_audience_fork_swaps_the_proof_module', async ({ page }) => {
    await page.goto('/');
    // Located by role and accessible name, which the page supplies ("Choose your view" is the fork's
    // own `aria-label`), so no test-only attribute is needed (33 §7.9).
    const fork = page.getByRole('navigation', { name: 'Choose your view' });

    // Default audience is practitioners, and the lab-only credential figures are absent.
    await expect(page.getByText('Showing the practitioner view')).toBeAttached();
    await expect(page.locator('[data-ledger-key="LG-GOLD"]')).toHaveCount(0);
    await expect(page.locator('[data-ledger-key="LG-CRED-VER"]')).toHaveCount(0);

    await fork.getByRole('link', { name: 'I work at an AI lab' }).click();
    await expect(page).toHaveURL(/\?for=labs$/);
    // The labs segment is the current one, and the lab proof module is now rendered.
    await expect(fork.getByRole('link', { name: 'I work at an AI lab' })).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[data-ledger-key="LG-GOLD"]').first()).toBeVisible();
    await expect(page.locator('[data-ledger-key="LG-CRED-VER"]').first()).toBeVisible();

    await fork.getByRole('link', { name: "I'm a practitioner" }).click();
    await expect(page).toHaveURL(/\?for=practitioners$/);
    await expect(page.locator('[data-ledger-key="LG-GOLD"]')).toHaveCount(0);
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
