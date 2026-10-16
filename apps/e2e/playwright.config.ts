/**
 * Playwright configuration for `@pantheons/e2e` — the projects of 33 §7.9.
 *
 * | project               | browsers                        | runs                       | proves |
 * |---|---|---|---|
 * | `smoke`               | Chromium                        | `main`, labelled PRs       | each MVP surface loads for its persona; one golden action per surface |
 * | `js-off`              | Chromium, `javaScriptEnabled: false` | `main`, weekly        | 01 §3.5 AP8: every MVP read page renders its facts; every MVP form posts without JS |
 * | `a11y`                | Chromium                        | with `smoke`               | axe over WCAG 2.0/2.1/2.2 A and AA on every visited page: 0 violations (01 §3.7) |
 * | `privacy`             | Chromium                        | with `smoke`               | no canary token on `labs.` pages or in any response body (X10, C15); `/w/*` reaches our hosts only (PLT-20, C9); no analytics before consent |
 * | `resilience`          | Chromium                        | weekly                     | workspace autosave offline and recovery (01 §3.4) |
 * | `journeys`            | Chromium                        | weekly, before releases    | one browser walk-through per journey of 32 |
 * | `cross-browser`       | Firefox                         | weekly                     | `smoke` and `js-off` |
 * | `cross-browser-webkit`| WebKit                          | weekly                     | `smoke` and `js-off` |
 *
 * 33 §7.9 lists Firefox and WebKit as one `cross-browser` row. A Playwright project is one browser, so
 * that row is two projects here; `weekly.yml` selects both.
 *
 * REPORTERS. `pr.yml` and `main.yml` used to pass `--reporter=list,json` with
 * `PLAYWRIGHT_JSON_OUTPUT_NAME` on the command line, with a comment saying the reporter "belongs to
 * `apps/e2e`'s own config, which does not exist yet". It exists now, so the JSON file — the third
 * enforcement source of 33 §7.2, which `cli-enforcement.ts --playwright` reads and the workflows
 * upload — is written from here, at the repository root under `.enforcement/playwright.json`. The env
 * variable still wins if it is set, so a caller can redirect it.
 *
 * No project has an empty test set. Playwright exits non-zero on `--project` naming an unknown project
 * and on a run that matches no test at all, so a project cannot report green while running nothing;
 * tests that wait on a dependency are `test.fixme` with the blocker named in the title, which shows in
 * the `list` reporter as a skip rather than as a pass.
 */
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { defineConfig, devices } from 'playwright/test';
import { BASE_URL, CHROMIUM_PATH, IS_CI, PORT, WEB_SERVER } from './src/config.js';

const here = dirname(new URL(import.meta.url).pathname);
const repoRoot = resolve(here, '..', '..');

/** The third enforcement source of 33 §7.2, at the path both workflows upload. */
const jsonOutput =
  process.env['PLAYWRIGHT_JSON_OUTPUT_NAME'] ?? resolve(repoRoot, '.enforcement', 'playwright.json');

/**
 * Chromium launch options. `E2E_CHROMIUM_PATH` is for a machine whose installed browser build does not
 * match the `playwright` version this package pins; unset, Playwright resolves the browser itself.
 * `exactOptionalPropertyTypes` is on, so the key is omitted rather than set to undefined.
 */
const chromiumLaunch = CHROMIUM_PATH === undefined ? {} : { launchOptions: { executablePath: CHROMIUM_PATH } };

const devCommand = `pnpm --filter @pantheons/web exec next dev --port ${PORT}`;
/** 33 §7.9's target runtime. Wired, not yet verified — see `src/config.ts`. */
const previewCommand = `pnpm --filter @pantheons/web run preview:worker -- --port ${PORT}`;

const webServer =
  WEB_SERVER === 'none'
    ? undefined
    : {
        command: WEB_SERVER === 'preview' ? previewCommand : devCommand,
        url: BASE_URL,
        cwd: repoRoot,
        reuseExistingServer: !IS_CI,
        // The OpenNext build is minutes, `next dev` is seconds; one ceiling covers both.
        timeout: 10 * 60 * 1000,
        env: { ENVIRONMENT: 'local', RELEASE_SHA: 'dev' },
        stdout: 'pipe' as const,
        stderr: 'pipe' as const,
      };

/**
 * `@axe-core/playwright` is CommonJS and resolves `playwright-core` through its own dependency graph.
 * Asserting that it resolves at config time turns a packaging mistake into one clear line instead of a
 * stack trace inside the first `a11y` test.
 */
createRequire(import.meta.url).resolve('@axe-core/playwright');

export default defineConfig({
  testDir: './tests',
  // 33 §7.9: "Tests never sleep: they wait for visible state." A generous expect timeout is what makes
  // that affordable; an explicit sleep in a test is a review failure.
  expect: { timeout: 10_000 },
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: IS_CI,
  // 33 §7.12: CI retries a browser test once and reports flakes; locally a failure is a failure.
  retries: IS_CI ? 1 : 0,
  // Two workers on CI (the runner is 4-core and shares it with Supabase); locally, Playwright's own
  // default. `exactOptionalPropertyTypes` means the key is omitted rather than set to undefined.
  ...(IS_CI ? { workers: 2 } : {}),
  reporter: [['list'], ['json', { outputFile: jsonOutput }], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    // `app.localhost` and friends are plain http locally (`upgrade-insecure-requests` is off outside
    // production, `security-headers.ts`), and a preview deployment sits behind Cloudflare Access.
    ignoreHTTPSErrors: true,
  },
  ...(webServer === undefined ? {} : { webServer }),
  projects: [
    // Not one of the §7.9 projects: a `dependencies` setup that waits for every inventoried page to
    // compile and answer 200, so a cold `next dev` cannot turn a first-hit 404 into a test failure.
    // See tests/warmup/reachable.setup.ts for the measurement behind it.
    {
      name: 'warmup',
      testMatch: /warmup\/.*\.setup\.ts$/,
      use: { ...devices['Desktop Chrome'], ...chromiumLaunch },
    },
    {
      name: 'smoke',
      testMatch: /smoke\/.*\.spec\.ts$/,
      dependencies: ['warmup'],
      use: { ...devices['Desktop Chrome'], ...chromiumLaunch },
    },
    {
      name: 'js-off',
      testMatch: /js-off\/.*\.spec\.ts$/,
      dependencies: ['warmup'],
      use: { ...devices['Desktop Chrome'], ...chromiumLaunch, javaScriptEnabled: false },
    },
    {
      name: 'a11y',
      testMatch: /a11y\/.*\.spec\.ts$/,
      dependencies: ['warmup'],
      use: { ...devices['Desktop Chrome'], ...chromiumLaunch },
    },
    {
      name: 'privacy',
      testMatch: /privacy\/.*\.spec\.ts$/,
      dependencies: ['warmup'],
      use: { ...devices['Desktop Chrome'], ...chromiumLaunch },
    },
    {
      name: 'resilience',
      testMatch: /resilience\/.*\.spec\.ts$/,
      dependencies: ['warmup'],
      use: { ...devices['Desktop Chrome'], ...chromiumLaunch },
    },
    {
      name: 'journeys',
      testMatch: /journeys\/.*\.spec\.ts$/,
      dependencies: ['warmup'],
      use: { ...devices['Desktop Chrome'], ...chromiumLaunch },
    },
    // The warm-up runs in Chromium, which is all these need — it warms the server, not the browser.
    // Note for whoever first runs these: Chromium and Firefox resolve `*.localhost` to loopback
    // themselves, which is how the suite reaches the three shell hosts without a hosts-file entry.
    // WebKit's behaviour here is untested; if `app.localhost` does not resolve, the three
    // `surface_sign_in_loads` cases are what will say so.
    {
      name: 'cross-browser',
      testMatch: /(?:smoke|js-off)\/.*\.spec\.ts$/,
      dependencies: ['warmup'],
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'cross-browser-webkit',
      testMatch: /(?:smoke|js-off)\/.*\.spec\.ts$/,
      dependencies: ['warmup'],
      use: { ...devices['Desktop Safari'] },
    },
  ],
});
