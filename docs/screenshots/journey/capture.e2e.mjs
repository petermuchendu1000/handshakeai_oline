// @ts-nocheck
// Journey (90 §7) page screenshots, desktop 1440x900 and mobile 390x844, modelled on
// docs/screenshots/marketing/capture.e2e.mjs. It photographs the pages the `slice` seed profile puts REAL data
// behind — a listing with a real engagement, a workspace with a real brief, a vetting queue with a real
// application, a pay run with real lines — so the founder sees populated pages rather than honest empty states.
//
//   pnpm seed                                   # the world these pages read
//   BASE_PORT=<next dev port> OUT=/tmp/journey node docs/screenshots/journey/capture.e2e.mjs
//   # then, only for the names the run reported SHOT:
//   cp /tmp/journey/*.png docs/screenshots/journey/
//
// Nothing is written for a page that 4xx/5xx'd or rendered an error banner, so a half-broken run cannot be
// mistaken for a clean one. Every id comes from `tooling/seed/.out/slice.json` or from the database — never
// hard-coded — and ONLY=<substring> re-captures a subset.
//
// Hosts: the marketing surface is `pantheonsai.localhost`, the practitioner app and workspace `app.localhost`,
// the ops console `ops.localhost` (10 §4.1: staff must hold aal2, so the run enrols a real TOTP factor and
// answers a real challenge rather than writing a session row).
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const LOCK = new URL('../../../apps/web/.next/dev/lock', import.meta.url).pathname;
function livePort() {
  if (process.env.BASE_PORT) return process.env.BASE_PORT;
  try {
    return String(JSON.parse(readFileSync(LOCK, 'utf8')).port);
  } catch {
    return '3000';
  }
}
const PORT = livePort();
const MARKETING = `http://pantheonsai.localhost:${PORT}`;
const APP = `http://app.localhost:${PORT}`;
const OPS = `http://ops.localhost:${PORT}`;
const MAILPIT = 'http://127.0.0.1:54324';
const OUT = process.env.OUT ?? '/tmp/journey';
mkdirSync(OUT, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const BAD = /available right now|Something broke on our side|Application error|Internal Server Error|This page could not be found/i;
const ONLY = process.env.ONLY ?? '';

function psql(sql) {
  return execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-Atc', sql], {
    env: { ...process.env, PGPASSWORD: 'postgres' },
  })
    .toString()
    .trim();
}

const world = JSON.parse(readFileSync(new URL('../../../tooling/seed/.out/slice.json', import.meta.url).pathname, 'utf8'));
const w = world.world;

/** One row or '' — so a page whose data a failed step never produced is simply left out of the sweep. */
const one = (sql) => {
  try {
    return psql(sql).split('\n')[0] ?? '';
  } catch {
    return '';
  }
};

const applicantId = w.personas.applicant.practitionerId ?? '';
const engagementId = w.engagementId ?? '';
const applicationId = w.applicationId ?? one(`select id from vetting.applications where practitioner_id = '${applicantId}' order by created_at desc limit 1`);
const attemptId = w.attemptId ?? one(`select id from vetting.qualification_attempts where practitioner_id = '${applicantId}' order by started_at desc limit 1`);
const qualBriefId = (w.qualBriefIds ?? [])[0] ?? one(`select id from work.briefs where practitioner_id = '${applicantId}' order by created_at limit 1`);
const prodBriefId = w.prodBriefId ?? '';
const placementId = w.placementId ?? one(`select id from staffing.placements where practitioner_id = '${applicantId}' order by created_at desc limit 1`);
const payRunId = w.payRunId ?? '';
// E-30's `[cycle]` segment accepts a statement id or a cycle id (`GetStatement`), so the statement's own id is used.
const statementId = w.statementId ?? one(`select id from pay.statements order by created_at desc limit 1`);

/**
 * name -> [host, path]. The order is the journey's, and the numbers continue the ones already in this folder so
 * a page keeps its name across runs. A page whose id is empty (its step failed) is dropped rather than shot
 * against a missing row.
 */
const PAGES = [
  ['01-m-05-listing', MARKETING, w.listingSlug ? `/briefs/${w.listingSlug}` : ''],
  ['01b-m-04-listings', MARKETING, '/briefs'],
  ['02-e-01-apply', APP, engagementId ? `/apply/${engagementId}` : ''],
  ['03-e-15-home', APP, '/home'],
  ['04-e-12-qualifications', APP, '/qualifications'],
  ['05-w-02-workspace', APP, qualBriefId ? `/w/${qualBriefId}` : ''],
  ['06-w-06-submitted', APP, qualBriefId ? `/w/${qualBriefId}/submitted` : ''],
  ['07-e-14-result', APP, attemptId ? `/qualifications/${attemptId}/result` : ''],
  ['08-e-16-briefs', APP, '/briefs'],
  ['11-e-29-pay', APP, '/pay'],
  ['12-e-30-statements', APP, '/pay/statements'],
  // Pages this folder did not have, each one empty before the slice reached its step.
  ['15-e-05-applications', APP, '/applications'],
  ['16-e-06-application', APP, applicationId ? `/applications/${applicationId}` : ''],
  ['17-e-17-placement', APP, placementId ? `/placements/${placementId}` : ''],
  ['18-e-19-engagement', APP, engagementId ? `/engagements/${engagementId}` : ''],
  ['19-w-02-production-brief', APP, prodBriefId ? `/w/${prodBriefId}` : ''],
  ['20-e-31-work-log', APP, '/pay/work-log'],
  ['21-e-30-statement', APP, statementId ? `/pay/statements/${statementId}` : ''],
  ['22-e-26-record', APP, '/record'],
  ['23-e-27-reviews', APP, '/record/reviews'],
  ['24-e-24-standing', APP, '/standing'],
  // Ops console.
  ['09-a-02-vetting-queue', OPS, '/vetting'],
  ['10-a-03-application', OPS, applicantId ? `/vetting/${applicantId}` : ''],
  ['13-a-16-pay-runs', OPS, '/pay/runs'],
  ['14-a-18-rates', OPS, '/pay/rates'],
  ['25-a-17-pay-run', OPS, payRunId ? `/pay/runs/${payRunId}` : ''],
  ['26-a-05-projects', OPS, '/projects'],
  ['27-a-06-project', OPS, w.projectId ? `/projects/${w.projectId}` : ''],
  ['28-a-07-project-staffing', OPS, w.projectId ? `/projects/${w.projectId}/staffing` : ''],
  ['29-a-11-qa', OPS, '/qa'],
  ['30-a-13-referees', OPS, '/qa/referees'],
  ['31-a-14-capacity', OPS, '/capacity'],
  ['32-a-27-commitments', OPS, '/commitments'],
].filter(([name, , path]) => path !== '' && name.includes(ONLY));

// ------------------------------------------------------------------------------------------------- sign-in
async function latestLinkFor(email) {
  for (let i = 0; i < 80; i += 1) {
    const search = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=1`)).json();
    const id = search.messages?.[0]?.ID;
    if (id) {
      const message = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
      const m = /token=([0-9a-f]+)&(?:amp;)?type=(\w+)/.exec(message.HTML ?? message.Text ?? '');
      if (m) return { tokenHash: m[1], type: m[2] };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no sign-in email for ${email}`);
}

async function signInByLink(page, host, email) {
  await page.goto(`${host}/auth`);
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/auth\/check-email/);
  const { tokenHash, type } = await latestLinkFor(email);
  const cookies = await page.context().cookies(host);
  const attempt = cookies.find((c) => c.name === 'pa_si')?.value.split('.')[0];
  await page.goto(`${host}/api/auth/confirm?attempt=${attempt}&token_hash=${tokenHash}&type=${type}`);
  await page.waitForLoadState('domcontentloaded');
}

/** RFC 6238, so an ops sign-in completes a real second step instead of faking the session's `aal`. */
function totp(secretBase32, now = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = secretBase32.replace(/[\s=]/g, '').toUpperCase();
  let bits = '';
  for (const c of clean) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac[mac.length - 1] & 0xf;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

/** Staff on ops must hold aal2 (10 §4.1), so the factor is enrolled in the browser the first time. */
async function enrolOrAnswerMfa(page) {
  await page.waitForLoadState('domcontentloaded');
  if (/\/auth\/mfa\/setup/.test(page.url())) {
    await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
    const secret = await page.getByTestId('totp-secret').textContent({ timeout: 30000 });
    await page.getByLabel('6-digit code from the app').fill(totp(secret));
    await page.getByRole('button', { name: 'Turn on' }).click();
    await page.getByText('Save your recovery codes').waitFor({ timeout: 30000 });
  }
}

const failures = [];
const shots = [];

async function shoot(context, name, host, path, suffix) {
  const url = `${host}${path}`;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const page = await context.newPage();
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
      const status = response?.status() ?? 0;
      await page.waitForTimeout(900);
      const text = await page.content();
      if (status >= 400 || BAD.test(text)) {
        failures.push(`${name}-${suffix}: HTTP ${status} ${BAD.exec(text)?.[0] ?? ''} ← ${url}`);
        console.log(`BAD  ${name}-${suffix} HTTP ${status} ← ${url}`);
        return;
      }
      if (/\/auth(\/|$)/.test(new URL(page.url()).pathname)) {
        failures.push(`${name}-${suffix}: redirected to ${page.url()} (not signed in for this surface)`);
        console.log(`BAD  ${name}-${suffix} redirected to sign-in`);
        return;
      }
      await page.screenshot({ path: `${OUT}/${name}-${suffix}.png`, fullPage: true });
      shots.push(`${name}-${suffix}`);
      console.log(`SHOT ${name}-${suffix} HTTP ${status} ← ${url}`);
      return;
    } catch (error) {
      if (attempt === 3) {
        failures.push(`${name}-${suffix}: ${error.message.split('\n')[0]} ← ${url}`);
        console.log(`BAD  ${name}-${suffix} ${error.message.split('\n')[0]}`);
        return;
      }
      await new Promise((r) => setTimeout(r, 8000));
    } finally {
      await page.close().catch(() => {});
    }
  }
}

// /dev/shm is small in this container and several agents share it, so the browser runs lean.
const LAUNCH = {
  executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
  args: ['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu', '--disable-extensions'],
};

async function main() {
  const browser = await chromium.launch(LAUNCH).catch(() => chromium.launch({ args: LAUNCH.args }));
  try {
    // Two signed-in sessions: the applicant on `app`, a staff persona on `ops`. The storage state of each is
    // reused for the phone context so the phone photographs the signed-in page rather than a sign-in form.
    const appCtx = await browser.newContext({ viewport: DESKTOP });
    appCtx.setDefaultTimeout(180_000);
    appCtx.setDefaultNavigationTimeout(180_000);
    const appPage = await appCtx.newPage();
    await signInByLink(appPage, APP, world.world.personas.applicant.email);
    await appPage.close();

    const opsCtx = await browser.newContext({ viewport: DESKTOP });
    opsCtx.setDefaultTimeout(180_000);
    opsCtx.setDefaultNavigationTimeout(180_000);
    const opsPage = await opsCtx.newPage();
    await signInByLink(opsPage, OPS, world.world.personas['supply-ops'].email);
    await enrolOrAnswerMfa(opsPage);
    await opsPage.close();

    const states = { [APP]: await appCtx.storageState(), [OPS]: await opsCtx.storageState() };

    for (const [suffix, viewport] of [['desktop', DESKTOP], ['mobile', MOBILE]]) {
      const contexts = new Map();
      const contextFor = async (host) => {
        if (!contexts.has(host)) {
          const context = await browser.newContext({
            viewport,
            ...(suffix === 'mobile' ? { isMobile: true, hasTouch: true } : {}),
            ...(states[host] ? { storageState: states[host] } : {}),
          });
          context.setDefaultTimeout(180_000);
          context.setDefaultNavigationTimeout(180_000);
          contexts.set(host, context);
        }
        return contexts.get(host);
      };
      for (const [name, host, path] of PAGES) await shoot(await contextFor(host), name, host, path, suffix);
      for (const context of contexts.values()) await context.close();
    }
    await appCtx.close();
    await opsCtx.close();
  } finally {
    await browser.close();
  }
  console.log(`\n${shots.length} captures written to ${OUT}`);
  if (failures.length > 0) {
    console.log(`${failures.length} FAILURES:`);
    for (const f of failures) console.log(`  ${f}`);
    process.exitCode = 1;
  }
}

await main();
