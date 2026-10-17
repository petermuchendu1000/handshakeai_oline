/**
 * `js-off`, 01 §3.5 AP8: "Renders without faith. Facts are server-rendered and work with JavaScript
 * off." 33 §7.9 splits it in two: "every MVP read page renders its facts; every MVP form posts
 * without JS".
 *
 * `javaScriptEnabled` is set on the test file as well as on the project, so the `cross-browser`
 * projects (which run the `smoke` and `js-off` files together) also run these with scripting off.
 *
 * A note on what makes this a real test rather than a smoke test with a flag: every assertion below is
 * on content or behaviour that a hydrated page would supply, so turning scripting back on could not
 * make a failing case pass. The fork is two links; the form is a native POST to a route handler whose
 * answer is a 303 back to the page with a status in the query.
 */
import { ANONYMOUS_READ_PAGES, DATABASE_READ_PAGES, url } from '../../src/surfaces.js';
import { expect, test } from '../../src/fixtures.js';

test.use({ javaScriptEnabled: false });

test.describe('every MVP read page renders its facts', () => {
  for (const mvp of ANONYMOUS_READ_PAGES) {
    test(`e2e.js_off.read_page_renders_its_facts: ${mvp.pageId} ${mvp.path}`, async ({ page }) => {
      const response = await page.goto(url(mvp.surface, mvp.path));
      expect(response?.status(), `${mvp.pageId} ${mvp.path}`).toBe(200);
      // The heading is the page's own fact, server-rendered: with no scripting there is nothing else
      // that could have produced it.
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(mvp.heading);
      // And the page is not an empty shell waiting for hydration.
      const main = page.getByRole('main');
      expect((await main.innerText()).trim().length, `${mvp.pageId} renders an empty <main>`).toBeGreaterThan(200);
    });
  }

  /**
   * The five public MVP read pages that read the database: M-10 /pay, M-13 /eligibility, M-32 /trust,
   * M-20 /ledger, S-12 /status. Each answers 500 with `CONFIG_INVALID: DATABASE_URL is not set` and
   * nothing else, so they are unconfigured here, not broken, and this is not a product defect.
   *
   * Still `test.fixme`, and the reason is narrow: CI does start a local Supabase and the workflows now
   * export DATABASE_URL to the web server, so this ought to pass there, but it has never been run,
   * and arming a gate with an assertion nobody has seen pass is the mirror image of the defect this
   * suite exists to remove. The first person to run the suite against the local stack should delete
   * the `.fixme` (one line) and keep whatever it then says: if these five really do 500 with a
   * database, that is an AP8 violation on five MVP pages and a red gate is the correct outcome.
   */
  test.fixme(
    'e2e.js_off.database_backed_read_pages_render_their_facts [unverified: never run against a local Supabase; delete the .fixme on the first run that has one]',
    async ({ page }) => {
      for (const mvp of DATABASE_READ_PAGES) {
        const response = await page.goto(url(mvp.surface, mvp.path));
        expect(response?.status(), `${mvp.pageId} ${mvp.path}`).toBe(200);
        await expect(page.getByRole('heading', { level: 1 })).toContainText(mvp.heading);
      }
    },
  );
});

/**
 * M-01 is being rebuilt a section at a time and is the hero alone today, so the audience fork that
 * used to be the golden action here is gone with the two blocks of content it switched between.
 * What is left to prove with scripting off is that the hero is server-rendered: the sample item is
 * static markup, so it must be readable in full with no script at all.
 */
test('e2e.js_off.m01_hero_renders_without_javascript', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Become the expert AI answers to.');
  const item = page.getByRole('figure', { name: 'What one piece of work looks like' });
  await expect(item).toBeVisible();
  await expect(item).toContainText('Not accepted');
  await expect(item).toContainText('An example of the work. Not medical advice.');
});

/**
 * M-19's waitlist form is the one public MVP form that is live (`(marketing)/forms/[form]/route.ts`:
 * "The `waitlist` form (M-19) IS live"). With scripting off, submitting it must still reach the server
 * and the server's answer must still reach the person.
 *
 * The case asserted is the refusal, on purpose and for two reasons: it needs no database, and it is
 * the one that proves the round trip rather than the happy path, a client-side validator would have
 * stopped the submission before it left the browser, so a server-rendered "the first box has to be
 * ticked" can only have come from the POST.
 */
test('e2e.js_off.m19_waitlist_form_posts_without_javascript', async ({ page }) => {
  await page.goto('/panels/clinical-medicine/notify');

  const form = page.locator('form#form');
  await expect(form).toHaveAttribute('method', /post/i);
  await expect(form).toHaveAttribute('action', '/forms/waitlist');

  // Every required field is filled, because with scripting off the browser's own constraint
  // validation is what stops an incomplete submission, a test that left one blank would never
  // reach the server and would be testing the browser rather than the product.
  await form.getByRole('textbox', { name: /^Email/ }).fill('sample-practitioner@example.test');
  await form.getByRole('textbox', { name: /^Your field/ }).fill('Clinical medicine');
  await form.getByRole('textbox', { name: /^Country you live in/ }).fill('United Kingdom');
  // Consent deliberately left unticked: that is the refusal being asserted.
  await form.getByRole('button', { name: 'Notify me' }).click();

  // The route handler answers 303 back to the page with the outcome in the query string.
  await expect(page).toHaveURL(/\/panels\/clinical-medicine\/notify\?status=needs-consent/);
  await expect(page.getByRole('status').filter({ hasText: 'The first box has to be ticked' })).toBeVisible();
  await expect(page.getByText('Nothing was kept.')).toBeVisible();
});

/**
 * The same page says so again for a different reason, and it matters that it does: no Turnstile widget
 * is configured, so the form fails CLOSED and says so on the page instead of taking details it cannot
 * store (`env.ts` on TURNSTILE_SITE_KEY). That banner disappearing would mean the bot check had been
 * made optional, which is the failure mode worth a test.
 */
test('e2e.js_off.m19_says_on_the_page_that_the_bot_check_is_not_configured', async ({ page }) => {
  await page.goto('/panels/clinical-medicine/notify');
  await expect(page.getByText('This form cannot accept submissions yet')).toBeVisible();
  await expect(page.getByText(/refuses every submission and stores nothing/)).toBeVisible();
});
