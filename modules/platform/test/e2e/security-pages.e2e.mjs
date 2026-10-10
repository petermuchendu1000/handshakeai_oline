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
  try {
    return execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-Atc', sql], {
      env: { ...process.env, PGPASSWORD: 'postgres' },
    })
      .toString()
      .trim();
  } catch (error) {
    // execFileSync puts psql's message in a Buffer, which prints as a wall of byte codes: show the text.
    throw new Error(`psql failed: ${String(error.stderr ?? '').trim()}\n  statement: ${sql.slice(0, 300)}`);
  }
}

/**
 * The same statement, but as the module's writer role. `platform.record_deletion_receipt` refuses any caller
 * that is not `writer_<owner_module>` or `app_retention` (26 §6.2), so a receipt cannot be forged from outside
 * the module that owns the data — including by a superuser at a psql prompt. The seed therefore becomes the
 * writer for one transaction rather than inserting the row behind the function's back, so what is photographed
 * is a receipt written exactly the way the retention executor writes one.
 */
function asWriter(role, sql) {
  return psql(`begin; set local role ${role}; ${sql}; commit`);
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
// The tenant's security profile: where the data is held and when we last reviewed it. `last_security_review_on`
// is set and `security_contact_staff_member_id` is left null on purpose, because D-14 is the whole point of this
// page: a fact we do not hold renders as "not recorded yet", never as silence or as a reassuring default.
psql(`insert into platform.tenant_security_profiles
        (lab_org_id, data_region, storage_region, last_security_review_on, open_findings_count, incident_state,
         last_content_deleted_on)
      values ('${labOrgId}', 'eu-west', 'eu-west', current_date - 9, 0, 'none', current_date - 2)`);

asWriter('writer_platform', `select platform.record_deletion_receipt(
        p_kind => 'tenant_content_deletion', p_owner_module => 'platform',
        p_scope_digest_sha256 => encode(sha256(('sample-tenant-content-${RUN}')::bytea), 'hex'),
        p_executed_at => now() - interval '11 days', p_category_code => 'lab_item_content',
        p_lab_org_id => '${labOrgId}'::uuid, p_row_count => 2041, p_object_count => 37,
        p_bytes_deleted => 48211904, p_is_lab_visible => true)`);
asWriter('writer_platform', `select platform.record_deletion_receipt(
        p_kind => 'retention', p_owner_module => 'platform',
        p_scope_digest_sha256 => encode(sha256(('sample-retention-batch-${RUN}')::bytea), 'hex'),
        p_executed_at => now() - interval '2 days', p_category_code => 'lab_item_content',
        p_lab_org_id => '${labOrgId}'::uuid, p_row_count => 148, p_object_count => 0,
        p_bytes_deleted => 1048576, p_is_lab_visible => true)`);

// ------------------------------------------------------------------------------ what L-19 reads (26 §4.6, D-19)
// Staff and system touches of this tenant's data, each with the reason the actor gave. Practitioner activity is
// seeded too, with `client_visibility = 'internal'`, so the page can be photographed proving the aggregation
// rule: a lab sees counts of practitioner work, never individual practitioner lines.
const staffUserId = psql(`with ins as (
    insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at, actor_kinds_held)
    values (gen_random_uuid(), 'ops', now() - interval '90 days', now() - interval '1 day', array['staff'])
    returning id) select id from ins`);
const staffMemberId = psql(`with ins as (
    insert into iam.staff_members (user_id, display_name, team, status, started_on)
    values ('${staffUserId}', 'SAMPLE-STAFF Delivery reviewer', 'delivery', 'active', current_date - 90)
    returning id) select id from ins`);

function audit(row) {
  psql(`insert into platform.audit_log
          (actor_kind, actor_user_id, actor_staff_member_id, actor_job, action, object_type, object_id,
           lab_org_id, result, denial_code, purpose_code, justification_ref, client_visibility, correlation_id,
           recorded_at, details)
        values ('${row.actorKind}', ${row.userId ? `'${row.userId}'` : 'null'},
                ${row.staffMemberId ? `'${row.staffMemberId}'` : 'null'},
                ${row.job ? `'${row.job}'` : 'null'}, '${row.action}', '${row.objectType}', gen_random_uuid(),
                '${labOrgId}', '${row.result}', ${row.denialCode ? `'${row.denialCode}'` : 'null'},
                ${row.purpose ? `'${row.purpose}'` : 'null'},
                ${row.justification ? `'${row.justification}'` : 'null'},
                '${row.visibility}', gen_random_uuid(), now() - interval '${row.hoursAgo} hours',
                jsonb_build_object('note', 'Sample audit row for the module 26 screenshot run'))`);
}
audit({ actorKind: 'staff', userId: staffUserId, staffMemberId, action: 'view', objectType: 'delivery', result: 'success', purpose: 'project_support', justification: 'SAMPLE-TICKET-4821', visibility: 'visible', hoursAgo: 2 });
audit({ actorKind: 'staff', userId: staffUserId, staffMemberId, action: 'export', objectType: 'delivery', result: 'success', purpose: 'project_support', justification: 'SAMPLE-TICKET-4821', visibility: 'visible', hoursAgo: 26 });
audit({ actorKind: 'staff', userId: staffUserId, staffMemberId, action: 'view', objectType: 'item', result: 'denied', denialCode: 'PROJECT_SCOPE', purpose: 'project_support', visibility: 'visible', hoursAgo: 49 });
audit({ actorKind: 'system', job: 'platform.execute_retention', action: 'retention_execute', objectType: 'retention_batch', result: 'success', visibility: 'visible', hoursAgo: 73 });
audit({ actorKind: 'system', job: 'platform.refresh_tenant_security', action: 'edit', objectType: 'security_profile', result: 'success', visibility: 'visible', hoursAgo: 220 });
// Practitioner work on this tenant's items: `aggregate_only`, so L-19 can be photographed proving D-19 — the
// lab sees how much work happened, never which individual did it.
for (let i = 0; i < 7; i += 1) {
  audit({ actorKind: 'practitioner', action: 'edit', objectType: 'brief', result: 'success', visibility: 'aggregate_only', hoursAgo: 3 + i * 5 });
}

/**
 * The 36 §3 job-token encoding (`v1.<issuer>.<payload b64url>.<hmac b64url>`), so this run can drive the REAL
 * jobs route rather than writing rollup rows by hand.
 */
function mintJobToken(job, runId, secret) {
  const now = Math.floor(Date.now() / 1000);
  // THREE parts, with the issuer inside the payload: `v1.<payload b64url>.<hmac b64url>`. The four-part form
  // this first used is what `verifyJobToken` refuses as malformed — the same mistake the jobs Worker was making.
  const message = `v1.${Buffer.from(JSON.stringify({ job, run_id: runId, iss: 'jobs', iat: now, exp: now + 120 })).toString('base64url')}`;
  return `${message}.${createHmac('sha256', secret).update(message).digest('base64url')}`;
}

/**
 * Run ONE named job through `POST /api/jobs/<job>`, the way `TriggerJobManually` and the dispatcher both do: a
 * `running` `job_runs` row first, then a token minted for that run. Deliberately not a dispatcher tick — a tick
 * claims every due slot, and this local stack is shared with other agents, so a screenshot run must not set the
 * retention executor or a pay job going against their data.
 */
async function runJob(jobName, secret) {
  const runId = psql(`with ins as (
      insert into platform.job_runs (job_name, trigger_kind, idempotency_key, status, started_at, correlation_id)
      values ('${jobName}', 'manual', 'manual:' || gen_random_uuid(), 'running', now(), gen_random_uuid())
      returning id) select id from ins`);
  // Node's resolver does not answer for `app.localhost` the way a browser does, so the request goes to the
  // loopback address with the host named in the header, which is what the host router reads anyway.
  const res = await fetch(`http://127.0.0.1:${PORT}/api/jobs/${jobName}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${mintJobToken(jobName, runId, secret)}`,
      'content-type': 'application/json',
      'x-run-id': runId,
      host: `app.localhost:${PORT}`,
    },
    body: JSON.stringify({}),
  });
  process.stdout.write(`job ${jobName} http=${res.status} ${(await res.text()).slice(0, 300)}\n`);
}

// The aggregated practitioner card reads `platform.audit_daily_rollups`, which `platform.rollup_audit_daily`
// fills — nothing reads raw `audit_log` rows for it, because D-19's whole point is that the lab sees counts that
// were computed, not lines that were hidden. So the run drives that one job through the real route and the card
// is photographed with the numbers production would put there.
const jobSecret = process.env.JOB_TOKEN_SECRET;
if (jobSecret) {
  await runJob('platform.rollup_audit_daily', jobSecret);
} else {
  process.stdout.write('JOB_TOKEN_SECRET not set: the aggregated card is photographed in its honest empty state\n');
}

// ------------------------------------------------------------------------------------------------------ the shots
await signInByLink(page, LABS, email);

// Complete the step-up for real — enrol TOTP and answer a challenge — rather than editing the session.
await page.goto(`${LABS}/auth/mfa/setup`);
await page.waitForLoadState('domcontentloaded');
const setUp = page.getByRole('button', { name: 'Set up an authenticator app' });
if ((await setUp.count()) === 0) {
  throw new Error(`/auth/mfa/setup did not offer enrolment. url=${page.url()} body=${((await page.textContent('body')) ?? '').replace(/\s+/g, ' ').slice(0, 600)}`);
}
await setUp.click();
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
