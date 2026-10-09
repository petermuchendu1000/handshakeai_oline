// @ts-nocheck: plain Node script run outside the TypeScript build (Playwright is not a dependency of this package).
// E2E for the identity reference vertical (33 §7.9, L7): Playwright (Chromium) against `next dev` and the local
// Supabase stack. Not part of `vitest`; run with:
//   BASE_PORT=3100 node modules/iam/test/e2e/auth.e2e.mjs
// Needs: the dev server on BASE_PORT with ENVIRONMENT=local, Mailpit at 127.0.0.1:54324, Postgres at :54322,
// SUPABASE_AUTH_ADMIN_KEY (local secret key) for the staff persona and the code-entry path.
// Writes screenshots to docs/screenshots/auth/. Moves to apps/e2e when that package exists.
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const PORT = process.env.BASE_PORT ?? '3100';
const APP = `http://app.localhost:${PORT}`;
const OPS = `http://ops.localhost:${PORT}`;
const MAILPIT = 'http://127.0.0.1:54324';
const AUTH = 'http://127.0.0.1:54321/auth/v1';
const ADMIN_KEY = process.env.SUPABASE_AUTH_ADMIN_KEY;
const SHOTS = new URL('../../../../docs/screenshots/auth/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(id, ok, detail = '') {
  results.push({ id, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ` — ${detail}` : ''}`);
  if (!ok) process.exitCode = 1;
}

function psql(sql) {
  return execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-Atc', sql], {
    env: { ...process.env, PGPASSWORD: 'postgres' },
  }).toString().trim();
}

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

async function latestLinkFor(email) {
  for (let i = 0; i < 40; i += 1) {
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

async function shoot(page, name, mobileContext) {
  await page.screenshot({ path: `${SHOTS}${name}-desktop.png`, fullPage: true });
  if (mobileContext) {
    const mobile = await mobileContext.newPage();
    await mobile.goto(page.url());
    await mobile.screenshot({ path: `${SHOTS}${name}-mobile.png`, fullPage: true });
    await mobile.close();
  }
}

async function signInByLink(page, base, email) {
  await page.goto(`${base}/auth`);
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/auth\/check-email/);
  const { tokenHash, type } = await latestLinkFor(email);
  const cookies = await page.context().cookies(base);
  const attempt = cookies.find((c) => c.name === 'pa_si')?.value.split('.')[0];
  await page.goto(`${base}/api/auth/confirm?attempt=${attempt}&token_hash=${tokenHash}&type=${type}`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' }).catch(() => chromium.launch());
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await desktop.newPage();
const stamp = Date.now();
const email = `e2e-practitioner-${stamp}@example.org`;

// --- S-01 → S-02 → link from the mail catcher → E-15 (sign-up) -------------------------------------------------
await page.goto(`${APP}/auth?next=${encodeURIComponent('/settings/security')}`);
check('e2e.iam.s05_context_tab', (await page.locator('#auth-context').textContent())?.includes('Sign in to manage') === true);
await page.goto(`${APP}/auth`);
const mobileAnon = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
await shoot(page, 's-01-sign-in', mobileAnon);
await page.getByLabel('Email address').fill(email);
await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForURL(/\/auth\/check-email/);
check('e2e.iam.s02_masked_address', (await page.textContent('body')).includes('e••••@example.org'));
const mobilePending = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, storageState: await desktop.storageState() });
await shoot(page, 's-02-check-email', mobilePending);
const link = await latestLinkFor(email);
const attempt = (await desktop.cookies(APP)).find((c) => c.name === 'pa_si').value.split('.')[0];

// The link opened in ANOTHER browser is not honoured there (session-fixation guard) and the token survives.
const other = await browser.newContext();
const otherPage = await other.newPage();
await otherPage.goto(`${APP}/api/auth/confirm?attempt=${attempt}&token_hash=${link.tokenHash}&type=${link.type}`);
check('e2e.iam.link_other_browser_not_signed_in', otherPage.url().includes('/auth/check-email'), otherPage.url());
await other.close();

await page.goto(`${APP}/api/auth/confirm?attempt=${attempt}&token_hash=${link.tokenHash}&type=${link.type}`);
await page.waitForURL(/\/home$/);
check('e2e.iam.signup_by_email_lands_on_e15', page.url().endsWith('/home'), page.url());
const userRow = psql(`select u.signup_host || ':' || (select count(*) from iam.contact_points c where c.user_id = u.id and c.kind = 'email' and c.status = 'verified') || ':' || (select count(*) from iam.contact_points c where c.user_id = u.id and c.kind = 'phone') from iam.users u join auth.users a on a.id = u.id where a.email = '${email}'`);
check('iam.signup_collects_email_only (e2e)', userRow === 'app:1:0', userRow);
const events = psql(`select count(*) from platform.outbox_events e join auth.users a on e.aggregate_id = a.id where a.email = '${email}' and e.type = 'iam.user.created'`);
check('e2e.iam.user_created_event_once', events === '1', events);

// --- E-50 and S-04 setup -----------------------------------------------------------------------------------------
await page.goto(`${APP}/settings/security`);
check('e2e.iam.e50_renders', (await page.textContent('h1'))?.includes('Security') === true);
const mobileSignedIn = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, storageState: await desktop.storageState() });
await shoot(page, 'e-50-settings-security', mobileSignedIn);
await page.getByRole('link', { name: 'Turn on two-step sign-in' }).click();
await page.waitForURL(/\/auth\/mfa\/setup/);
await shoot(page, 's-04-mfa-setup-start', mobileSignedIn);
await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
const secretText = await page.getByTestId('totp-secret').textContent({ timeout: 15000 });
await shoot(page, 's-04-mfa-setup-connect', null);
await page.getByLabel('6-digit code from the app').fill(totp(secretText));
await page.getByRole('button', { name: 'Turn on' }).click();
await page.getByText('Save your recovery codes').waitFor({ timeout: 15000 });
const codes = await page.locator('.pa-auth__codes li').count();
check('e2e.iam.s04_ten_recovery_codes', codes === 10, String(codes));
await shoot(page, 's-04-mfa-recovery-codes', null);
await page.getByLabel("I've stored these somewhere safe").check();
await page.getByRole('link', { name: 'Finish' }).click();
await page.waitForURL(/\/settings\/security/);
const hashes = psql(`select count(*) filter (where code_sha256 ~ '^[0-9a-f]{64}$') || ':' || count(*) from iam.mfa_recovery_codes r join auth.users a on a.id = r.user_id where a.email = '${email}' and r.superseded_at is null`);
check('iam.secrets_never_persisted_in_clear (recovery codes, e2e)', hashes === '10:10', hashes);

// --- Sign out; sign in again with the 6-digit code; S-04 challenge ------------------------------------------------
await page.getByRole('button', { name: 'Sign out of this device' }).click();
await page.waitForURL(/\/auth$/);
await page.getByLabel('Email address').fill(email);
await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForURL(/\/auth\/check-email/);
// Local Supabase's default template carries only the link; the admin API returns the current 6-digit code.
const generated = await (await fetch(`${AUTH}/admin/generate_link`, {
  method: 'POST',
  headers: { apikey: ADMIN_KEY, authorization: `Bearer ${ADMIN_KEY}`, 'content-type': 'application/json' },
  body: JSON.stringify({ type: 'magiclink', email }),
})).json();
await page.getByLabel('6-digit code').fill(generated.email_otp);
await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForURL(/\/auth\/mfa(\?|$)/);
check('e2e.iam.enrolled_factor_challenged', page.url().includes('/auth/mfa'), page.url());
const mobileChallenge = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, storageState: await desktop.storageState() });
await shoot(page, 's-04-mfa-challenge', mobileChallenge);
await new Promise((r) => setTimeout(r, 31000 - (Date.now() % 30000))); // a fresh TOTP step
await page.getByLabel('6-digit code').fill(totp(secretText));
await page.getByRole('button', { name: 'Verify' }).click();
await page.waitForURL(/\/home$/);
check('e2e.iam.code_and_totp_sign_in', page.url().endsWith('/home'), page.url());

// --- JS off: S-01 posts and reaches S-02 (AP8) ---------------------------------------------------------------------
const noJs = await browser.newContext({ javaScriptEnabled: false });
const noJsPage = await noJs.newPage();
await noJsPage.goto(`${APP}/auth`);
await noJsPage.fill('input[name=email]', `e2e-nojs-${stamp}@example.org`);
await noJsPage.click('button[type=submit]');
await noJsPage.waitForURL(/\/auth\/check-email/);
check('e2e.iam.s01_works_without_js', noJsPage.url().includes('/auth/check-email'));

// --- Staff persona on ops: A-29 behind TOTP -----------------------------------------------------------------------
const staffEmail = `e2e-staff-${stamp}@example.org`;
const created = await (await fetch(`${AUTH}/admin/users`, {
  method: 'POST',
  headers: { apikey: ADMIN_KEY, authorization: `Bearer ${ADMIN_KEY}`, 'content-type': 'application/json' },
  body: JSON.stringify({ email: staffEmail, email_confirm: true }),
})).json();
psql(`
  insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held) values ('${created.id}', 'ops', now(), now(), '{staff}');
  insert into iam.staff_members (user_id, display_name, team, status, started_on) values ('${created.id}', 'E2E Security Admin', 'security', 'active', current_date);
  insert into iam.access_grants (staff_member_id, role_id, client_scope, field_scope, starts_at, expires_at, decision_record_id, recorded_by)
  select sm.id, r.id, 'all', 'all', now(), now() + interval '30 days', gen_random_uuid(), sm.user_id
    from iam.staff_members sm, iam.roles r where sm.user_id = '${created.id}' and r.code = 'security_admin';`);
const staffContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const staffPage = await staffContext.newPage();
await staffPage.goto(`${OPS}/auth`);
await signInByLink(staffPage, OPS, staffEmail);
await staffPage.waitForURL(/\/auth\/mfa\/setup/);
check('e2e.iam.staff_required_to_enrol_mfa', staffPage.url().includes('/auth/mfa/setup'));
await staffPage.getByRole('button', { name: 'Set up an authenticator app' }).click();
const staffSecret = await staffPage.getByTestId('totp-secret').textContent({ timeout: 15000 });
await staffPage.getByLabel('6-digit code from the app').fill(totp(staffSecret));
await staffPage.getByRole('button', { name: 'Turn on' }).click();
await staffPage.getByText('Save your recovery codes').waitFor({ timeout: 15000 });
await staffPage.goto(`${OPS}/admin/access`);
check('e2e.iam.a29_renders_for_aal2_staff', (await staffPage.textContent('body')).includes('E2E Security Admin'));
const mobileStaff = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, storageState: await staffContext.storageState() });
await shoot(staffPage, 'a-29-staff-access', mobileStaff);

await browser.close();
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed`);
