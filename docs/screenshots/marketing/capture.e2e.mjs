// @ts-nocheck
// Marketing (M) page screenshots, desktop 1440x900 and mobile 390x844, modelled on
// modules/content/test/e2e/pages.e2e.mjs. Writes into a staging directory; only a complete,
// clean run is copied into docs/screenshots/marketing/.
// It lives here, beside the captures it produces, because the marketing surface owns this folder.
//
//   BASE_PORT=<next dev port> OUT=/tmp/shots node docs/screenshots/marketing/capture.e2e.mjs
//   # then, only if the run reports no failures:
//   cp /tmp/shots/*.png docs/screenshots/marketing/
//
// A 4xx/5xx or an error banner is reported as a failure and no file is written for it, so a
// half-broken run can never be mistaken for a clean one.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

/**
 * The dev server's port. Several agents share one `next dev` in this repo and it moves when one
 * of them restarts it, so the port is read from Next's own lock file unless BASE_PORT says
 * otherwise, and re-read whenever a navigation is refused.
 */
const LOCK = new URL('../../../apps/web/.next/dev/lock', import.meta.url).pathname;
function livePort() {
  if (process.env.BASE_PORT) return process.env.BASE_PORT;
  try {
    return String(JSON.parse(readFileSync(LOCK, 'utf8')).port);
  } catch {
    return '3000';
  }
}
let BASE = `http://pantheonsai.localhost:${livePort()}`;
const OUT = process.env.OUT;
mkdirSync(OUT, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

/** name -> path. One entry per M page that exists, plus the states worth evidencing. */
const PAGES = [
  ['m-01-home', '/'],
  ['m-01-home-labs', '/?for=labs'],
  ['m-02-practitioners', '/practitioners'],
  ['m-03-field-medicine', '/practitioners/fields/medicine'],
  ['m-03-field-law', '/practitioners/fields/law'],
  ['m-03-field-software', '/practitioners/fields/software'],
  ['m-04-briefs', '/briefs'],
  ['m-05-listing', '/briefs/sample-cardiology-evaluation-briefs'],
  ['m-05-listing-not-open', '/briefs/sample-cardiology-evaluation-briefs?status=not-open'],
  ['m-06-how-it-works', '/how-it-works'],
  ['m-07-good-standing', '/good-standing'],
  ['m-10-pay', '/pay'],
  ['m-11-work-log-policy', '/work-log-policy'],
  ['m-12-agreement', '/agreement'],
  ['m-13-eligibility', '/eligibility'],
  ['m-16-faq', '/help/practitioners'],
  ['m-16-faq-search', '/help/practitioners?q=pay'],
  ['m-19-notify', '/panels/medicine/notify'],
  ['m-19-notify-check-failed', '/panels/medicine/notify?status=check-failed'],
  ['m-19-notify-needs-consent', '/panels/medicine/notify?status=needs-consent'],
  ['m-19-notify-waitlisted', '/panels/medicine/notify?status=waitlisted'],
  ['m-19-notify-other-field', '/panels/oncology/notify'],
  ['m-20-ledger', '/ledger'],
  ['m-21-ledger-figure', '/ledger/realised-pay'],
  ['m-24-about', '/about'],
  ['m-30-labs', '/labs'],
  ['m-31-independence', '/labs/independence'],
  ['m-32-trust', '/trust'],
  ['m-33-quality', '/labs/quality'],
  ['m-34-evaluations', '/labs/evaluations'],
  ['m-35-expert-data', '/labs/expert-data'],
  ['m-36-environments', '/labs/environments'],
  ['m-37-network', '/labs/network'],
  ['m-43-scope', '/labs/scope'],
  // Not M pages, but public pages on this host whose status tones the marketing sweep owns: S-18 carries the
  // same subscribe form as M-31, and S-08/S-12 are the two pages where a status colour is chosen per row.
  // They keep the uppercase names the earlier legal run gave that set.
  ['S-08-maintenance', '/maintenance'],
  ['S-12-status', '/status'],
  ['S-18-subprocessors', '/legal/subprocessors'],
];

/** An error banner or a server error is a defect, not a screenshot: the run reports it and fails. */
const BAD = /available right now|Something broke on our side|Application error|Internal Server Error/i;

/** ONLY=<substring> re-captures just the pages whose name matches, e.g. after a copy change. */
const ONLY = process.env.ONLY ?? '';
const SELECTED = PAGES.filter(([name]) => name.includes(ONLY));

const failures = [];

/**
 * One capture. The page is created inside the retry loop: a tab that crashes (memory pressure
 * when several agents share the machine) cannot be navigated again, and a restarted dev server
 * listens on a new port, so both are recovered by starting over with a fresh tab.
 */
async function shoot(context, name, path, suffix) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const page = await context.newPage();
    const url = `${BASE}${path}`;
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
      const status = response?.status() ?? 0;
      await page.waitForTimeout(700);
      const text = await page.content();
      if (status >= 400 || BAD.test(text)) {
        failures.push(`${name}-${suffix}: HTTP ${status} ${BAD.exec(text)?.[0] ?? ''} ← ${url}`);
        console.log(`BAD  ${name}-${suffix} HTTP ${status} ← ${url}`);
        return;
      }
      await page.screenshot({ path: `${OUT}/${name}-${suffix}.png`, fullPage: true });
      console.log(`SHOT ${name}-${suffix} HTTP ${status} ← ${url}`);
      return;
    } catch (error) {
      if (attempt === 5) {
        failures.push(`${name}-${suffix}: ${error.message.split('\n')[0]} ← ${url}`);
        console.log(`BAD  ${name}-${suffix} ${error.message.split('\n')[0]}`);
        return;
      }
      await new Promise((r) => setTimeout(r, 10000));
      BASE = `http://pantheonsai.localhost:${livePort()}`;
    } finally {
      await page.close().catch(() => {});
    }
  }
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? undefined });
  try {
    for (const [suffix, viewport] of [['desktop', DESKTOP], ['mobile', MOBILE]]) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      for (const [name, path] of SELECTED) await shoot(context, name, path, suffix);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (failures.length > 0) {
    console.log(`\n${failures.length} FAILURES:`);
    for (const f of failures) console.log(`  ${f}`);
    process.exitCode = 1;
  } else {
    console.log(`\nAll ${SELECTED.length * 2} captures clean.`);
  }
}

await main();
