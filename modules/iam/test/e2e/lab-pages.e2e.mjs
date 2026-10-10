// @ts-nocheck: plain Node script run outside the TypeScript build (Playwright is not a dependency of this package).
// Screenshots for module 10's lab-portal pages — L-21 Access control and 10's API-keys section of L-17 —
// against `next dev` and the local Supabase stack, desktop 1440x900 and mobile 390x844, into
// docs/screenshots/iam/.
//   BASE_PORT=3210 node modules/iam/test/e2e/lab-pages.e2e.mjs
//
// Everything seeded here is obviously synthetic ("Sample Lab", `@example.org`, "SAMPLE-" staff names) so a
// screenshot can never be mistaken for a real customer's organisation or a real colleague of ours. The flags
// `iam.lab_api` and `iam.lab_sso` are turned on for the run, because both features are v1 and the pages are
// photographed in both states: the honest "not switched on yet" state and the working one.
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const PORT = process.env.BASE_PORT ?? '3610';
const APP = `http://app.localhost:${PORT}`;
const LABS = `http://labs.localhost:${PORT}`;
const MAILPIT = 'http://127.0.0.1:54324';
const SHOTS = new URL('../../../../docs/screenshots/iam/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

function psql(sql) {
  return execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-Atc', sql], {
    env: { ...process.env, PGPASSWORD: 'postgres' },
  })
    .toString()
    .trim();
}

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

/** Sign in by email link on one host. The attempt id is in the `pa_si` cookie the request set. */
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

/** RFC 6238, so the run can complete a real two-step sign-in instead of faking the session's `aal`. */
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

// A fresh tenant per run: the invitation token hash and the key prefix are both unique columns, so reusing
// one organisation would make the second run collide rather than re-seed.
const RUN = Date.now().toString(16).slice(-8);
const hex = (n) => Array.from({ length: n }, (_, i) => RUN[i % RUN.length]).join('');

// Several agents share this container, so the browser runs lean: /dev/shm is small here and a full-page
// screenshot of a long page is the first thing to be killed when memory runs out.
const LAUNCH = {
  executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
  args: ['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu', '--disable-extensions', '--js-flags=--max-old-space-size=512'],
};
const browser = await chromium.launch(LAUNCH).catch(() => chromium.launch({ args: LAUNCH.args }));
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await desktop.newPage();
// `next dev` compiles a route on first request, so give every navigation room for a cold compile.
desktop.setDefaultTimeout(180_000);
desktop.setDefaultNavigationTimeout(180_000);

// -------------------------------------------------------------------------------------------------- the admin
// A first-time visitor on labs. is refused before any row is written (10 §4.1 step 8: no membership, no
// session), so the admin is created on the app host first, given the membership, then signed in on labs.
const email = `sample-lab-admin-${Date.now()}@example.org`;
await signInByLink(page, APP, email);
const adminId = psql(`select id from iam.users order by first_signed_in_at desc limit 1`);

const labOrgId = psql(`
  with made as (insert into labs.lab_orgs (name, sector_label, data_region, status)
                values ('Sample Lab (synthetic ${RUN})', 'frontier_lab', 'eu-west', 'active')
                returning id)
  select id from made`);
psql(`insert into iam.lab_access_policies (lab_org_id, allow_google, mfa_required_all, session_max_hours)
      values ('${labOrgId}', false, false, 12) on conflict (lab_org_id) do nothing`);
psql(`insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
      select '${labOrgId}', '${adminId}', r.id, 'all', 'active', now() - interval '40 days'
        from iam.roles r where r.code = 'lab_admin'
         and not exists (select 1 from iam.lab_memberships m where m.lab_org_id = '${labOrgId}' and m.user_id = '${adminId}')`);
psql(`update iam.users set actor_kinds_held = array['lab_member'] where id = '${adminId}'`);

// ----------------------------------------------------------------------------------------------- colleagues
// Two synthetic colleagues so the people table is photographed with rows, including a suspended one, and a
// guest whose access ends on a date. Their user rows are inserted directly: these people never sign in.
let colleagueNo = 0;
function colleague(roleCode, status, joinedDaysAgo, expiresInDays) {
  colleagueNo += 1;
  // `psql -Atc` prints the command tag after a RETURNING row, so every insert that yields an id is wrapped
  // in a CTE and selected: otherwise the value carries "INSERT 0 1" into the next statement.
  const id = psql(`with ins as (
                     insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
                     values (gen_random_uuid(), 'labs', now() - interval '${joinedDaysAgo} days',
                             now() - interval '${joinedDaysAgo} days', array['lab_member']) returning id)
                   select id from ins`);
  const membershipId = psql(`with ins as (
      insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at, expires_at)
      select '${labOrgId}', '${id}', r.id, 'all', '${status}', now() - interval '${joinedDaysAgo} days',
             ${expiresInDays === null ? 'null' : `now() + interval '${expiresInDays} days'`}
        from iam.roles r where r.code = '${roleCode}'
      returning id)
    select id from ins`);
  // Every real member arrives through an invitation, and L-21 names them by the masked address it carried.
  // Seeding the accepted invitation is what makes the "Who" column show what production will show.
  const n = String(colleagueNo);
  psql(`insert into iam.lab_invitations (lab_org_id, membership_id, email_normalised, email_sha256, kind,
                                         token_sha256, status, expires_at, send_count, last_sent_at,
                                         invited_by_user_id, accepted_by_user_id, accepted_at)
        values ('${labOrgId}', '${membershipId}', 'sample.${roleCode}@example.org', '${hex(63)}${n}', 'member',
                '${hex(63)}${n}', 'accepted', now() - interval '${joinedDaysAgo} days', 1,
                now() - interval '${joinedDaysAgo} days', '${adminId}', '${id}',
                now() - interval '${joinedDaysAgo} days')`);
  return id;
}
const researcher = colleague('lab_researcher', 'active', 30, null);
colleague('lab_engineer', 'suspended', 18, null);
colleague('lab_guest', 'active', 2, 12);
// One labs session for the researcher, so "Last active" shows a real date rather than "—".
psql(`insert into iam.session_contexts (session_id, user_id, actor_kind, host, lab_org_id, auth_method, aal,
                                        last_seen_at, idle_expires_at, absolute_expires_at)
      values (gen_random_uuid(), '${researcher}', 'lab_member', 'labs', '${labOrgId}', 'email_link', 'aal1',
              now() - interval '3 hours', now() + interval '1 day', now() + interval '7 days')`);

// An invitation still waiting, with its masked address and resend count.
const invitedMembership = psql(`with ins as (
    insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status)
    select '${labOrgId}', null, r.id, 'all', 'invited' from iam.roles r where r.code = 'lab_project_manager'
    returning id)
  select id from ins`);
psql(`insert into iam.lab_invitations (lab_org_id, membership_id, email_normalised, email_sha256, kind,
                                       token_sha256, status, expires_at, send_count, last_sent_at, invited_by_user_id)
      values ('${labOrgId}', '${invitedMembership}', 'sample.colleague@example.org', repeat('a', 64), 'member',
              '${hex(64)}', 'pending', now() + interval '5 days', 2, now() - interval '1 day', '${adminId}')`);

// ------------------------------------------------------------------------------------------- our own staff
// D-82: the lab reads which of our staff can reach its data. Synthetic staff, clearly marked.
// A staff user of our own, separate from the lab admin: the lab admin is the customer, not our employee.
const staffUserId = psql(`with ins as (
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
    values (gen_random_uuid(), 'ops', now() - interval '60 days', now() - interval '1 day', array['staff'])
    returning id)
  select id from ins`);
const staffMemberId = psql(`with ins as (
    insert into iam.staff_members (user_id, display_name, team, status, started_on)
    values ('${staffUserId}', 'SAMPLE-STAFF Support agent', 'support', 'active', current_date - 60)
    returning id)
  select id from ins`);
psql(`insert into iam.access_grants (staff_member_id, role_id, client_scope, client_lab_org_ids, field_scope,
                                     field_ids, starts_at, expires_at, decision_record_id, recorded_by)
      select '${staffMemberId}', r.id, 'listed', array['${labOrgId}']::uuid[], 'all', '{}',
             now() - interval '2 days', now() + interval '28 days', gen_random_uuid(), '${staffUserId}'
        from iam.roles r where r.code = 'support_agent'`);

// -------------------------------------------------------------------------------------------- keys and SSO
setFlag('iam.lab_api', false);
setFlag('iam.lab_sso', false);

// Two keys: one healthy, one inside the fourteen-day notice window, so both L-17 states are photographed.
psql(`insert into iam.api_keys (lab_org_id, name, key_prefix, secret_sha256, scopes, project_scope,
                                expires_at, status, created_by_user_id, last_used_at, last_used_ip_region)
      values ('${labOrgId}', 'Sample ingest pipeline', 'pak_${hex(8)}', repeat('c', 64),
              array['items:write','deliveries:read'], 'all', now() + interval '72 days', 'active',
              '${adminId}', now() - interval '35 minutes', 'eu-west'),
             ('${labOrgId}', 'Sample delivery puller', 'pak_${hex(8).split('').reverse().join('')}', repeat('d', 64),
              array['deliveries:read'], 'all', now() + interval '6 days', 'active',
              '${adminId}', now() - interval '2 days', 'us-east')`);

const ssoConnection = psql(`with ins as (
      insert into iam.sso_connections (lab_org_id, protocol, idp_display_name, status)
      values ('${labOrgId}', 'saml', 'Sample Identity Provider', 'verifying') returning id)
    select id from ins`);
psql(`insert into iam.sso_connection_domains (lab_org_id, sso_connection_id, domain, verification_token)
      values ('${labOrgId}', '${ssoConnection}', 'sample-lab-${RUN}.example.org', 'sampletoken${hex(20)}')`);

// ------------------------------------------------------------------------------------------------ the shots
await signInByLink(page, LABS, email);
let mobileContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  storageState: await desktop.storageState(),
});
mobileContext.setDefaultTimeout(180_000);
mobileContext.setDefaultNavigationTimeout(180_000);

async function shoot(name, path) {
  await page.goto(`${LABS}${path}`);
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}${name}-desktop.png`, fullPage: true });
  const mobile = await mobileContext.newPage();
  await mobile.goto(`${LABS}${path}`);
  await mobile.waitForLoadState('domcontentloaded');
  await mobile.waitForTimeout(800);
  await mobile.screenshot({ path: `${SHOTS}${name}-mobile.png`, fullPage: true });
  await mobile.close();
  process.stdout.write(`shot ${name}\n`);
}

// First, the state a fresh email-link session is really in. `lab_admin` requires two-step sign-in, and
// `app.has_lab_permission` refuses every permission of such a role while the session is `aal1` (35 R-086),
// so the admin can read these pages and change nothing. Both pages are photographed saying exactly that,
// because this is what a new admin sees on their first visit and the wrong explanation sends them nowhere.
setFlag('iam.lab_api', true);
await shoot('L-21-step-up-needed', '/settings/members');

// Now complete the step-up for real — enrol TOTP and answer a challenge — rather than editing the session.
await page.goto(`${LABS}/auth/mfa/setup`);
await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
const secret = await page.getByTestId('totp-secret').textContent({ timeout: 30_000 });
// A code can straddle a 30-second TOTP step, so one retry on a fresh step rather than a flaky run.
for (let attempt = 0; attempt < 3; attempt += 1) {
  if (attempt > 0) await page.waitForTimeout(31_000 - (Date.now() % 30_000));
  await page.getByLabel('6-digit code from the app').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();
  // The recovery-code list is the structural marker of step 3, so the check does not depend on copy.
  const saved = await page
    .locator('.pa-auth__codes li')
    .first()
    .waitFor({ timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  if (saved) break;
  process.stdout.write(`enrol attempt ${attempt} did not reach step 3; url=${page.url()} text=${((await page.textContent('body')) ?? '').replace(/\s+/g, ' ').slice(0, 300)}\n`);
  if (attempt === 2) throw new Error(`two-step enrolment never completed: ${((await page.textContent('body')) ?? '').slice(0, 600)}`);
}
await page.getByLabel("I've stored these somewhere safe").check();
await page.getByRole('link', { name: 'Finish' }).click();
await page.waitForLoadState('domcontentloaded');

// The mobile context is rebuilt from the stepped-up session, so the phone shows the admin view too.
const stepped = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  storageState: await desktop.storageState(),
});
stepped.setDefaultTimeout(180_000);
stepped.setDefaultNavigationTimeout(180_000);
mobileContext = stepped;

// L-17 keys with the API off: the section says the API is not open yet rather than offering a create form.
setFlag('iam.lab_api', false);
await shoot('L-17-keys-unavailable', '/settings/api');

// L-17 keys with the API on: the table, the expiry notice, and "Create key".
setFlag('iam.lab_api', true);
await shoot('L-17-keys', '/settings/api');

// L-21 as an admin who has stepped up: people, invitations, invite form, policy, roles matrix and our staff.
await shoot('L-21-access-control', '/settings/members');

// L-21 with single sign-on on: the connection, its DNS record and the enforcement guard.
setFlag('iam.lab_sso', true);
await shoot('L-21-sso', '/settings/members');

await browser.close();
process.stdout.write('done\n');
