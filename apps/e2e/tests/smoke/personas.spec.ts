/**
 * `smoke` — the six persona golden actions of 33 §7.9.
 *
 * Every test here is written against the persona it needs and is marked `test.fixme` with its blocker
 * named, not stubbed out and not conditionally skipped. The bodies are real: removing the `fixme` once
 * the dependency lands is the whole change.
 *
 * The blockers, each named on the test it blocks. They are specific defects, not "not ready":
 *
 *   B1  `staffing.ComposeOffer` answers `STAFFING.DEPENDENCY_UNAVAILABLE {"cause":"offer_facts_unsourced"}`:
 *       twelve engagement terms an offer must state that no command in the system can fill
 *       (documents, acceptedQualifications, supportRoute, payoutSchedule, paidActivities,
 *       overrunCapBps, requiresIdentityVerification, requiresCalibration, requiresClientChecks,
 *       taskFamily, excludeConcurrentTaskFamily, acceptsParentField), six of which need founder
 *       decisions. No offer means no placement, no brief, no review, no delivery batch and nothing
 *       payable — so it blocks four of the six golden actions here, and the `privacy` and `resilience`
 *       projects with them. This is the deepest blocker in the system.
 *   B2  `vetting.StartApplicationIntent` answers `VETTING.DEPENDENCY_UNAVAILABLE
 *       {"query":"labs.GetEngagementTerms","code":"LABS.UNAUTHENTICATED"}` — module 13's query
 *       refusing the applicant. The rest of E-01's world now exists (the engagement opens with a
 *       `live` public listing and a signed SOW), so this is the last thing between the suite and a
 *       real apply.
 *   B3  No GoTrue here. A staff second factor is a row in `auth.mfa_factors`, which belongs to
 *       Supabase Auth (10 §1 lists it as an upstream the system does not own). This container has no
 *       Docker, so the local `auth` schema is a stub with `auth.users` only and there is no factor to
 *       enrol or challenge. CI runs the real GoTrue through `supabase start`, where `src/auth.ts`
 *       enrols the factor through S-04 itself — so B3 is a local blocker, not a seeder one.
 *   B4  `pay.run` answers `PAY.RUN_CHECKS_FAILED {"reason":"no_payable_items"}`, downstream of B1:
 *       nothing is payable until a brief has been worked.
 *
 * The journey suites `e2e.j1_…`–`e2e.j7_…` of §7.9 / 32 §12.3 run BELOW the browser, in
 * `apps/web/test/journeys/`, and are not this package's. The browser walk-throughs of the same
 * journeys are the `journeys` project.
 */
import { expect, test } from '../../src/fixtures.js';
import { origin } from '../../src/surfaces.js';

test.fixme(
  'e2e.smoke.golden_apply [blocked: B2 vetting.StartApplicationIntent -> labs.GetEngagementTerms LABS.UNAUTHENTICATED]',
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

test.fixme('e2e.smoke.golden_open_and_submit_a_brief [blocked: B1 staffing.ComposeOffer offer_facts_unsourced, so no placement and no brief]', async ({ page, as }) => {
  await as('practitioner');
  await page.goto(`${origin('app')}/home`);
  await page.getByRole('link', { name: /brief/i }).first().click();
  await expect(page).toHaveURL(/\/w\//);
  // W-01 is the workspace; the submit lands on W-03 (`/w/:briefId/submitted`).
  await page.getByRole('button', { name: /submit/i }).click();
  await expect(page).toHaveURL(/\/w\/[^/]+\/submitted$/);
});

test.fixme('e2e.smoke.golden_review [blocked: B1 staffing.ComposeOffer offer_facts_unsourced, so nothing is submitted to review]', async ({ page, as }) => {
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
test.fixme('e2e.smoke.golden_approve_a_pay_run_as_two_staff [blocked: B4 pay.run no_payable_items (downstream of B1); B3 no GoTrue locally]', async ({ browser }) => {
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

test.fixme('e2e.smoke.golden_publish_a_standard_release [blocked: B3 no GoTrue locally; the world for this one exists, so it is the first ops_* action to clear in CI]', async ({ page, as }) => {
  await as('ops_standards');
  await page.goto(`${origin('ops')}/projects`);
  await page.getByRole('link', { name: /standard/i }).first().click();
  await page.getByRole('button', { name: /publish/i }).click();
  await expect(page.getByRole('status')).toContainText(/published/i);
});

test.fixme('e2e.smoke.golden_accept_a_delivery [blocked: B1 staffing.ComposeOffer offer_facts_unsourced, so no delivery batch exists]', async ({ page, as }) => {
  await as('lab_admin');
  await page.goto(`${origin('labs')}/`);
  await page.getByRole('link', { name: /deliver/i }).first().click();
  await page.getByRole('button', { name: /accept/i }).click();
  await expect(page.getByRole('status')).toContainText(/accepted/i);
});
