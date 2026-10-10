// @ts-nocheck: plain Node script run outside the TypeScript build (Playwright is not a dependency of this package).
// Screenshots for module 26's lab-portal security surfaces — L-20 Security overview and L-19 Access log —
// against `next dev` and the local Supabase stack, desktop 1440x900 and mobile 390x844, into
// docs/screenshots/platform/.
//   BASE_PORT=3417 node modules/platform/test/e2e/security-pages.e2e.mjs
//
// Every row seeded here is obviously synthetic ("Sample Lab", `@example.org`, "SAMPLE-" staff names), so a
// screenshot can never be mistaken for a real customer's organisation. Nothing here invents a commitment
// figure: `C16.lab_breach_notice_hours` is left exactly as the migrations leave it, so L-20 photographs the
// honest pre-live variant ("we have not published a window") rather than a number nobody approved.
//
// Both pages read through `app.has_lab_permission(lab_org_id, 'security:read')`, and every lab role carries
// `requires_mfa` (35 R-086), so the run completes a real TOTP step-up instead of editing the session's `aal`.
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = require('playwright');

const PORT = process.env.BASE_PORT ?? '3417';
const APP = `http://app.localhost:${PORT}`;
const LABS = `http://labs.localhost:${PORT}`;
const MAILPIT = 'http://127.0.0.1:54324';
const SHOTS = new URL('../../../../docs/screenshots/platform/', import.meta.url).pathname;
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

const RUN = Date.now().toString(16).slice(-8);

// ----------------------------------------------------------------------------------------- the tenant and admin
const email = `sample-lab-security-${Date.now()}@example.org`;
const LAUNCH = {
  executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
  args: ['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu', '--disable-extensions', '--js-flags=--max-old-space-size=512'],
};
const browser = await chromium.launch(LAUNCH).catch(() => chromium.launch({ args: LAUNCH.args }));
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await desktop.newPage();
desktop.setDefaultTimeout(180_000);
desktop.setDefaultNavigationTimeout(180_000);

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
      select '${labOrgId}', '${adminId}', r.id, 'all', 'active', now() - interval '60 days'
        from iam.roles r where r.code = 'lab_admin'
         and not exists (select 1 from iam.lab_memberships m where m.lab_org_id = '${labOrgId}' and m.user_id = '${adminId}')`);
psql(`update iam.users set actor_kinds_held = array['lab_member'] where id = '${adminId}'`);

// -------------------------------------------------------------------------------- what L-20 reads (26 §4.13)
// The tenant's security profile: where the data is held, and what we have and have not recorded. `attestations`
// is deliberately left with one recorded and one missing entry, because D-14 is the whole point of this page:
// an attestation we do not hold must render as "not recorded yet", never as silence.
psql(`insert into platform.tenant_security_profiles
        (lab_org_id, data_region, residency_commitment, subprocessor_regions, incident_state, attestations,
         last_reviewed_at, reviewed_by_user_id)
      values ('${labOrgId}', 'eu-west', 'eu_only', array['eu-west','eu-central'], 'none',
              jsonb_build_object('soc2_type2', jsonb_build_object('status','recorded','as_of','2026-06-30'),
                                 'iso27001', jsonb_build_object('status','not_recorded')),
              now() - interval '9 days', '${adminId}')`);

// Two deletion receipts, the C15 artefact the page lists. Both are real rows written the ordinary way, so the
// digest and the reference are whatever the table computes.
psql(`select platform.record_deletion_receipt(
        p_scope => 'practitioner_account', p_subject_kind => 'practitioner',
        p_subject_ref => 'SAMPLE-SUBJECT-${RUN}', p_lab_org_id => '${labOrgId}'::uuid,
        p_category_code => 'lab_item_content', p_rows_deleted => 148, p_rows_anonymised => 12,
        p_executed_by => 'platform.execute_retention', p_notes => 'Sample receipt for the module 26 screenshot run.')`);
psql(`select platform.record_deletion_receipt(
        p_scope => 'retention_batch', p_subject_kind => 'lab_org',
        p_subject_ref => '${labOrgId}', p_lab_org_id => '${labOrgId}'::uuid,
        p_category_code => 'lab_item_content', p_rows_deleted => 2041, p_rows_anonymised => 0,
        p_executed_by => 'platform.execute_retention', p_notes => 'Sample scheduled batch for the screenshot run.')`);

// ------------------------------------------------------------------------------ what L-19 reads (26 §4.6, D-19)
// Staff and system touches of this tenant's data, each with the reason the actor gave. Practitioner activity is
// seeded too, with `client_visibility = 'internal'`, so the page can be photographed proving the aggregation
// rule: a lab sees counts of practitioner work, never individual practitioner lines.
const staffUserId = psql(`with ins as (
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
    values (gen_random_uuid(), 'ops', now() - interval '90 days', now() - interval '1 day', array['staff'])
    returning id) select id from ins`);
psql(`insert into iam.staff_members (user_id, display_name, team, status, started_on)
      values ('${staffUserId}', 'SAMPLE-STAFF Delivery reviewer', 'ops', 'active', current_date - 90)`);

function audit(actorKind, actorUserId, action, objectType, result, visibility, hoursAgo, reason) {
  psql(`insert into platform.audit_log
          (actor_kind, actor_user_id, actor_module, action, object_type, object_id, lab_org_id, result,
           client_visibility, reason, recorded_at, details)
        values ('${actorKind}', ${actorUserId === null ? 'null' : `'${actorUserId}'`},
                ${actorKind === 'system' ? `'platform'` : 'null'}, '${action}', '${objectType}',
                gen_random_uuid(), '${labOrgId}', '${result}', '${visibility}',
                ${reason === null ? 'null' : `'${reason}'`}, now() - interval '${hoursAgo} hours',
                jsonb_build_object('note', 'Sample audit row for the module 26 screenshot run'))`);
}
audit('staff', staffUserId, 'view', 'delivery', 'success', 'visible', 2, 'Checked a delivery the lab reported as short.');
audit('staff', staffUserId, 'export', 'delivery', 'success', 'visible', 26, 'Exported the delivery manifest at the lab’’s request.');
audit('staff', staffUserId, 'view', 'item', 'denied', 'visible', 49, 'Opened an item outside the granted project scope; refused.');
audit('system', null, 'delete', 'retention_batch', 'success', 'visible', 73, 'Scheduled retention batch for category lab_item_content.');
audit('system', null, 'edit', 'security_profile', 'success', 'visible', 220, 'Recorded the tenant data region review.');
for (let i = 0; i < 7; i += 1) {
  audit('practitioner', null, 'edit', 'brief', 'success', 'internal', 3 + i * 5, null);
}

// ------------------------------------------------------------------------------------------------------ the shots
await signInByLink(page, LABS, email);

// Complete the step-up for real — enrol TOTP and answer a challenge — rather than editing the session.
await page.goto(`${LABS}/auth/mfa/setup`);
await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
const secret = await page.getByTestId('totp-secret').textContent({ timeout: 30_000 });
for (let attempt = 0; attempt < 3; attempt += 1) {
  if (attempt > 0) await page.waitForTimeout(31_000 - (Date.now() % 30_000));
  await page.getByLabel('6-digit code from the app').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();
  const saved = await page
    .locator('.pa-auth__codes li')
    .first()
    .waitFor({ timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  if (saved) break;
  if (attempt === 2) throw new Error(`two-step enrolment never completed: ${((await page.textContent('body')) ?? '').slice(0, 600)}`);
}
await page.getByLabel("I've stored these somewhere safe").check();
await page.getByRole('link', { name: 'Finish' }).click();
await page.waitForLoadState('domcontentloaded');

const mobileContext = await browser.newContext({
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

await shoot('L-20-security-overview', '/security');
await shoot('L-19-access-log', '/security/access-log');
// The filters are a plain GET form, so the filtered view is a URL: photographed to prove it works with JS off.
await shoot('L-19-access-log-denied', '/security/access-log?result=denied');

await browser.close();
process.stdout.write('done\n');
