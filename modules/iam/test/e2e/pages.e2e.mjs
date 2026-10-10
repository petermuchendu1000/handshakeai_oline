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

async function shoot(page, name, _unused, path) {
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
const page = await desktop.newPage();
/** Built after sign-in from the desktop context's cookies, so the phone photographs the signed-in page. */
let mobileContext = null;
// `next dev` compiles a route on first request, so give every navigation room for a cold compile.
desktop.setDefaultTimeout(180_000);
desktop.setDefaultNavigationTimeout(180_000);

const email = `sample-practitioner-${Date.now()}@example.org`;
await signInByLink(page, email);
mobileContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  storageState: await desktop.storageState(),
});
mobileContext.setDefaultTimeout(180_000);
mobileContext.setDefaultNavigationTimeout(180_000);
const userId = psql(`select id from iam.users where id = (select u.id from iam.users u order by u.created_at desc limit 1)`);
// A synthetic practitioner record, so E-51 consults 17 and 14 the way it does for a real one.
psql(`insert into profile.practitioners (user_id, status, professional_name) values ('${userId}', 'active', 'Sample Practitioner') on conflict (user_id) do nothing`);

/** A flag is a versioned rules row (26 §2.2, ADR-0029); the newest version wins. */
function setFlag(key, on) {
  psql(
    `with f as (select id, current_version_no + 1 as next from platform.feature_flags where key = '${key}'),
          v as (insert into platform.feature_flag_versions (flag_id, version_no, rules, reason, set_by_user_id)
                select f.id, f.next, jsonb_build_object('default', ${on ? 'true' : 'false'}),
                       'Screenshot run for the module 10 build', '00000000-0000-0000-0000-000000000000'
                  from f returning flag_id, version_no)
     update platform.feature_flags set current_version_no = v.version_no from v where platform.feature_flags.id = v.flag_id`,
  );
}

// E-09 with the flag off: the step says honestly that it is not available yet (D-52).
setFlag('iam.phone_verification', false);
await shoot(page, 'E-09-unavailable', mobileContext, '/verify/phone');

// E-09 with the flag on: the real form, both consents separate, and the phone-is-not-a-factor line.
setFlag('iam.phone_verification', true);
await shoot(page, 'E-09-add-phone', mobileContext, '/verify/phone');

// E-51 with nothing owed: the deletion can be scheduled.
await shoot(page, 'E-51-delete-account', mobileContext, '/settings/delete');

// E-51 blocked by pay (C5). The blockers are written in the ClosureBlockersV1 shape the command produces, so
// the page is photographed rendering exactly what `ScheduleAccountDeletion` would store when 17 reports money
// owed and 14 reports a live placement; the amounts are synthetic.
psql(
  `insert into iam.account_closures (user_id, status, cooling_off_ends_at, blockers, created_by)
   values ('${userId}', 'blocked', now() + interval '7 days',
           '[{"kind":"pay_owed","amount":{"amountMinor":"12500","currency":"GBP"},"expectedOn":"2026-11-02"},
             {"kind":"pay_held","amount":{"amountMinor":"4000","currency":"GBP"},"accountReviewRef":"AR-1182","reviewBy":"2026-11-01"},
             {"kind":"active_engagement","count":1}]'::jsonb, '${userId}')`,
);
await shoot(page, 'E-51-blocked-pay-owed', mobileContext, '/settings/delete');

// …and the scheduled state with its cooling-off date and Cancel (E-51 banner on every page).
psql(`update iam.account_closures set status = 'scheduled', blockers = '[]'::jsonb where user_id = '${userId}'`);
await shoot(page, 'E-51-scheduled', mobileContext, '/settings/delete');

await browser.close();
console.log('done');
