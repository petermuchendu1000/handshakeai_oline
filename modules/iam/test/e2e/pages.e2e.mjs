// @ts-nocheck: plain Node script run outside the TypeScript build (Playwright is not a dependency of this package).
// Screenshots for the rest of module 10's practitioner pages (E-09 phone, E-51 delete account) against
// `next dev` and the local Supabase stack, desktop 1440x900 and mobile 390x844 into docs/screenshots/iam/.
//   BASE_PORT=3210 node modules/iam/test/e2e/pages.e2e.mjs
// The persona is clearly synthetic ("Sample ..."), and the flag `iam.phone_verification` is turned on for the
// run so E-09 can be photographed in both states: available and not available.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const PORT = process.env.BASE_PORT ?? '3210';
const APP = `http://app.localhost:${PORT}`;
const MAILPIT = 'http://127.0.0.1:54324';
const SHOTS = new URL('../../../../docs/screenshots/iam/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

function psql(sql) {
  return execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-Atc', sql], {
    env: { ...process.env, PGPASSWORD: 'postgres' },
  }).toString().trim();
}

async function latestLinkFor(email) {
  for (let i = 0; i < 60; i += 1) {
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

async function signInByLink(page, email) {
  await page.goto(`${APP}/auth`);
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/auth\/check-email/);
  const { tokenHash, type } = await latestLinkFor(email);
  const cookies = await page.context().cookies(APP);
  const attempt = cookies.find((c) => c.name === 'pa_si')?.value.split('.')[0];
  await page.goto(`${APP}/api/auth/confirm?attempt=${attempt}&token_hash=${tokenHash}&type=${type}`);
  await page.waitForLoadState('domcontentloaded');
}

async function shoot(page, name, mobileContext, path) {
  if (path) {
    await page.goto(`${APP}${path}`);
    await page.waitForLoadState('domcontentloaded');
  }
  await page.screenshot({ path: `${SHOTS}${name}-desktop.png`, fullPage: true });
  const mobile = await mobileContext.newPage();
  await mobile.goto(page.url());
  await mobile.waitForLoadState('domcontentloaded');
  await mobile.screenshot({ path: `${SHOTS}${name}-mobile.png`, fullPage: true });
  await mobile.close();
  console.log(`shot ${name}`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' }).catch(() => chromium.launch());
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await desktop.newPage();

const email = `sample-practitioner-${Date.now()}@example.org`;
await signInByLink(page, email);
const userId = psql(`select id from iam.users where id = (select u.id from iam.users u order by u.created_at desc limit 1)`);
// A synthetic practitioner record, so E-51 consults 17 and 14 the way it does for a real one.
psql(`insert into profile.practitioners (user_id, status, professional_name) values ('${userId}', 'active', 'Sample Practitioner') on conflict (user_id) do nothing`);

// E-09 with the flag off: the step says honestly that it is not available yet (D-52).
psql(`update platform.feature_flags set is_enabled = false where key = 'iam.phone_verification'`);
await shoot(page, 'E-09-unavailable', mobileContext, '/verify/phone');

// E-09 with the flag on: the real form, both consents separate, and the phone-is-not-a-factor line.
psql(`update platform.feature_flags set is_enabled = true where key = 'iam.phone_verification'`);
await shoot(page, 'E-09-add-phone', mobileContext, '/verify/phone');

// E-51 with nothing owed: the deletion can be scheduled.
await shoot(page, 'E-51-delete-account', mobileContext, '/settings/delete');

await browser.close();
console.log('done');
