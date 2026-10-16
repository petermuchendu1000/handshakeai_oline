/**
 * `smoke` — the six persona golden actions of 33 §7.9.
 *
 * Every test here is written against the persona it needs and is marked `test.fixme` with its blocker
 * named, not stubbed out and not conditionally skipped. The bodies are real: removing the `fixme` once
 * the dependency lands is the whole change.
 *
 * Blockers, in the order they have to be cleared:
 *
 *   B1  the `e2e` seed profile does not exist. 33 §3.5 defines it as "`demo` plus fixed personas with
 *       stored login states for Playwright"; `tooling/seed` has `minimal` and `slice`, and `demo` does
 *       not exist either. `main.yml`'s `pnpm run --if-present seed --profile=e2e` is a silent no-op.
 *       `src/personas.ts` states the persona contract this suite needs.
 *   B2  E-01 Start application is dead in production, and is being fixed separately. Nothing in this
 *       suite is built on it until it holds.
 *
 * The journey suites `e2e.j1_…`–`e2e.j7_…` of §7.9 / 32 §12.3 run BELOW the browser, in
 * `apps/web/test/journeys/`, and are not this package's. The browser walk-throughs of the same
 * journeys are the `journeys` project.
 */
import { expect, test } from '../../src/fixtures.js';
import { origin } from '../../src/surfaces.js';

test.fixme(
  'e2e.smoke.golden_apply [blocked: B1 e2e seed profile; B2 E-01 Apply is dead in production]',
  async ({ page, as }) => {
    await as('applicant');
    // The applicant reaches E-01 from a published engagement listing, not by URL, so the smoke test
    // walks the same path a person does.
    await page.goto(`${origin('app')}/briefs`);
    await page.getByRole('link', { name: /apply/i }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/application/i);
    await page.getByRole('button', { name: /start|continue/i }).click();
    // E-05 is the waiting room the application lands in.
    await expect(page).toHaveURL(/\/applications\//);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  },
);

test.fixme('e2e.smoke.golden_open_and_submit_a_brief [blocked: B1 e2e seed profile]', async ({ page, as }) => {
  await as('practitioner');
  await page.goto(`${origin('app')}/home`);
  await page.getByRole('link', { name: /brief/i }).first().click();
  await expect(page).toHaveURL(/\/w\//);
  // W-01 is the workspace; the submit lands on W-03 (`/w/:briefId/submitted`).
  await page.getByRole('button', { name: /submit/i }).click();
  await expect(page).toHaveURL(/\/w\/[^/]+\/submitted$/);
});

test.fixme('e2e.smoke.golden_review [blocked: B1 e2e seed profile]', async ({ page, as }) => {
  await as('referee');
  await page.goto(`${origin('app')}/record/reviews`);
  await page.getByRole('link').filter({ hasText: /review/i }).first().click();
  await page.getByRole('button', { name: /submit|record/i }).click();
  await expect(page.getByRole('status')).toBeVisible();
});

/**
 * Two people, not one. 25 §4.12's separation of duties is the point of the test: the same account
 * preparing and approving would make the assertion vacuous, so the second half runs in a second
 * browser context signed in as a different person, and the approval control must be absent for the
 * preparer.
 */
test.fixme('e2e.smoke.golden_approve_a_pay_run_as_two_staff [blocked: B1 e2e seed profile]', async ({ browser }) => {
  const preparing = await browser.newContext();
  const preparer = await preparing.newPage();
  const approving = await browser.newContext();
  const approver = await approving.newPage();
  try {
    const { signIn } = await import('../../src/auth.js');
    await signIn(preparer, 'ops_pay_preparer');
    await preparer.goto(`${origin('ops')}/pay/runs`);
    await preparer.getByRole('link').first().click();
    await preparer.getByRole('button', { name: /prepare|propose/i }).click();
    await expect(preparer.getByRole('button', { name: /approve/i })).toHaveCount(0);

    await signIn(approver, 'ops_pay_approver');
    await approver.goto(preparer.url());
    await approver.getByRole('button', { name: /approve/i }).click();
    await expect(approver.getByRole('status')).toContainText(/approved/i);
  } finally {
    await preparing.close();
    await approving.close();
  }
});

test.fixme('e2e.smoke.golden_publish_a_standard_release [blocked: B1 e2e seed profile]', async ({ page, as }) => {
  await as('ops_standards');
  await page.goto(`${origin('ops')}/projects`);
  await page.getByRole('link', { name: /standard/i }).first().click();
  await page.getByRole('button', { name: /publish/i }).click();
  await expect(page.getByRole('status')).toContainText(/published/i);
});

test.fixme('e2e.smoke.golden_accept_a_delivery [blocked: B1 e2e seed profile]', async ({ page, as }) => {
  await as('lab_admin');
  await page.goto(`${origin('labs')}/`);
  await page.getByRole('link', { name: /deliver/i }).first().click();
  await page.getByRole('button', { name: /accept/i }).click();
  await expect(page.getByRole('status')).toContainText(/accepted/i);
});
