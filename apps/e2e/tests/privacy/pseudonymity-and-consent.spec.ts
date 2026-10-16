/**
 * `privacy` — the browser-level half of CLAUDE.md principle 4 ("Labs see practitioners pseudonymously
 * by default") and of C9/C15.
 *
 * 33 §7.9 asks this project for three things:
 *   1. on every `labs.` page the HTML and every response body contain no canary token (X10, C15)
 *   2. on `/w/*` every network request goes to our hosts only
 *      (`platform.csp_blocks_third_party_on_workspace`, PLT-20, C9)
 *   3. no analytics request before consent (`platform.analytics_requires_consent`)
 *
 * The DATABASE half of (1) is already covered and is not duplicated here: pgTAP and the per-module
 * read-model tests (`staffing.lab_read_models_pseudonymous`,
 * `labs.x10_lab_read_models_have_no_identifiers`, 33 §7.5) assert that no lab-facing query returns a
 * canary. This project asserts the next layer: that nothing puts one back on the page or into a
 * response body on the way to the browser.
 *
 * Note what is deliberately NOT a leak: the practitioner's pseudonym. `tooling/seed` leaves it
 * canary-free on purpose because it is exactly what a lab is meant to see (C20, D-07), so the scan is
 * on the `CANARY-`/`canary-` prefixes only — see `src/canaries.ts`.
 */
import { canaryHits } from '../../src/canaries.js';
import { ANONYMOUS_READ_PAGES, origin, url } from '../../src/surfaces.js';
import { expect, test } from '../../src/fixtures.js';

/**
 * (3) No analytics before consent. Runnable today, and worth running on the public surface: the
 * marketing site is where a visitor arrives before any consent exists, and the CSP allows no
 * third-party origin at all except Cloudflare Turnstile's challenge host
 * (`apps/web/src/server/security-headers.ts`). So the assertion is the strict one — an anonymous first
 * visit must make no cross-origin request whatsoever — which catches an analytics snippet, a font CDN
 * and a pixel alike, rather than only the hosts someone remembered to list.
 *
 * Carries the registered control name of 33 §7.9 and the `@control` tag of §7.10.
 */
test('platform.analytics_requires_consent @control', async ({ page, traffic }) => {
  for (const mvp of ANONYMOUS_READ_PAGES) {
    const response = await page.goto(url(mvp.surface, mvp.path));
    expect(response?.status(), `${mvp.pageId} ${mvp.path}`).toBe(200);
  }
  expect(
    traffic.thirdParty().filter((candidate) => !candidate.startsWith('https://challenges.cloudflare.com/')),
    'an anonymous visitor who has consented to nothing reached a third-party origin',
  ).toEqual([]);
});

/** And nothing stored a consent-bearing analytics identifier on its own initiative. */
test('e2e.privacy.no_analytics_identifier_before_consent', async ({ page }) => {
  await page.goto('/');
  const cookies = await page.context().cookies();
  expect(
    cookies.filter((c) => /^(?:_ga|_gid|ph_|ajs_|mp_|_fbp)/.test(c.name)).map((c) => c.name),
    'an analytics cookie was set before any consent was given',
  ).toEqual([]);
});

/**
 * (1) The canary scan. The body is the real scan; it waits on the `e2e` seed profile, which does not
 * exist (33 §3.5; `tooling/seed` has `minimal` and `slice`, and `main.yml`'s `seed --profile=e2e` is a
 * silent no-op). `minimal` already seeds the canaries this reads for — what is missing is a lab
 * persona with a panel to look at.
 */
test.fixme(
  'labs.x10_no_canary_token_on_any_lab_page @control [blocked: staffing.ComposeOffer offer_facts_unsourced, so no lab panel of practitioners exists to scan]',
  async ({ page, as, traffic }) => {
    await as('lab_admin');
    const labsPages = ['/', '/diligence', '/billing', '/security', '/security/access-log', '/settings/members'];
    for (const path of labsPages) {
      const response = await page.goto(`${origin('labs')}${path}`);
      expect(response?.status(), `labs${path}`).toBeLessThan(400);
      const html = await page.content();
      expect(canaryHits(html), `canary token in the HTML of labs${path}`).toEqual([]);
    }
    for (const body of await traffic.bodies()) {
      if (body.body === null) continue;
      expect(canaryHits(body.body), `canary token in the response body of ${body.url}`).toEqual([]);
    }
  },
);

/**
 * Following a panel into a practitioner's lab-facing profile is where a leak would actually show up:
 * the list can be pseudonymous while the detail view is not.
 */
test.fixme(
  'labs.x10_lab_panel_shows_the_pseudonym_and_no_identifier [blocked: staffing.ComposeOffer offer_facts_unsourced, so no lab panel exists]',
  async ({ page, as }) => {
    await as('lab_admin');
    await page.goto(`${origin('labs')}/`);
    await page.getByRole('link', { name: /project/i }).first().click();
    await page.getByRole('link', { name: /panel/i }).click();
    const panel = await page.content();
    expect(canaryHits(panel), 'canary token on the lab panel list').toEqual([]);
    // The pseudonym is what a lab is meant to see (C20, D-07), so its absence is also a failure.
    await expect(page.getByRole('link').filter({ hasText: /^[A-Z][a-z]+ [A-Z][a-z]+$/ }).first()).toBeVisible();
    await page.getByRole('link').filter({ hasText: /./ }).last().click();
    expect(canaryHits(await page.content()), 'canary token on the lab-facing practitioner detail').toEqual([]);
  },
);

/**
 * (2) `/w/*` reaches our hosts only. The workspace is the one surface where a third-party request
 * would carry a lab's unpublished material off our infrastructure, which is why C9 and PLT-20 single
 * it out. Waits on the `e2e` seed profile for a practitioner with an open brief; `/w/empty` answers
 * 500 without a database, so there is no anonymous stand-in to point this at.
 */
test.fixme(
  'platform.csp_blocks_third_party_on_workspace @control [blocked: staffing.ComposeOffer offer_facts_unsourced, so no practitioner has an open brief at /w/*]',
  async ({ page, as, traffic }) => {
    await as('practitioner');
    await page.goto(`${origin('app')}/home`);
    await page.getByRole('link', { name: /brief/i }).first().click();
    await expect(page).toHaveURL(/\/w\//);
    expect(traffic.thirdParty(), 'the workspace reached a host that is not ours').toEqual([]);
  },
);
