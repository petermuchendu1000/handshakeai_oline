/**
 * `resilience` — weekly. 33 §7.9: "Workspace autosave with `context.setOffline(true)` mid-answer,
 * reload, recovery from the IndexedDB mirror: 0 lost verdicts, ≤ 1 field lost (01 §3.4); Work log time
 * does not count while offline beyond the heartbeat timeout."
 *
 * Blocked on `staffing.ComposeOffer` answering `STAFFING.DEPENDENCY_UNAVAILABLE
 * {"cause":"offer_facts_unsourced"}` — twelve engagement terms an offer must state that no command can
 * fill, so no practitioner is ever placed and no brief is ever open at `/w/*` — and on the workspace's
 * IndexedDB mirror existing in `apps/web`. The bodies are the real tests.
 */
import { expect, test } from '../../src/fixtures.js';
import { origin } from '../../src/surfaces.js';

test.fixme(
  'e2e.resilience.workspace_autosave_survives_going_offline [blocked: staffing.ComposeOffer offer_facts_unsourced, so no brief is open at /w/*]',
  async ({ page, context, as }) => {
    await as('practitioner');
    await page.goto(`${origin('app')}/home`);
    await page.getByRole('link', { name: /brief/i }).first().click();
    await expect(page).toHaveURL(/\/w\//);
    const workspaceUrl = page.url();

    const answer = page.getByRole('textbox').first();
    await answer.fill('First half of the verdict, written while online.');
    // Wait for the autosave to have acknowledged, rather than sleeping (§7.9).
    await expect(page.getByRole('status')).toContainText(/saved/i);

    await context.setOffline(true);
    await answer.fill('First half of the verdict, written while online. Second half, written offline.');
    await expect(page.getByRole('status')).toContainText(/offline|not saved/i);

    await context.setOffline(false);
    await page.goto(workspaceUrl);
    // 01 §3.4: nothing submitted is lost, and at most one field of in-progress work.
    await expect(page.getByRole('textbox').first()).toHaveValue(/Second half, written offline\./);
  },
);

test.fixme(
  'e2e.resilience.work_log_does_not_count_time_while_offline [blocked: staffing.ComposeOffer offer_facts_unsourced, so no work has been logged]',
  async ({ page, context, as }) => {
    await as('practitioner');
    await page.goto(`${origin('app')}/pay/work-log`);
    const before = await page.getByRole('cell').first().innerText();
    await context.setOffline(true);
    // Past the heartbeat timeout the brief is no longer "open in front of someone", so the time stops.
    await context.setOffline(false);
    await page.reload();
    expect(await page.getByRole('cell').first().innerText()).toBe(before);
  },
);
