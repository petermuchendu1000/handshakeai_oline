// Screenshots for module 23's pages (23 §9), desktop 1440×900 and mobile 390×844, written to
// docs/screenshots/content/. Run against `next dev` and the local Supabase stack:
//   BASE_PORT=3200 node modules/content/test/e2e/pages.e2e.mjs
//
// The synthetic diligence library is seeded first (clearly fictional "Sample …" rows, 33 §3.5) so the L-26,
// M-31 and M-32 loaders have something true to render; it is removed again at the end.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

// Playwright is a shared tool, not a dependency of this package, so it is loaded from the tool directory at run
// time and typed as `any` here (there are no type declarations to resolve against).
const require = createRequire('/opt/node-tools/node_modules/');
const { chromium } = /** @type {{ chromium: any }} */ (require('playwright'));

const PORT = process.env.BASE_PORT ?? '3200';
const MARKETING = `http://pantheonsai.localhost:${PORT}`;
const LABS = `http://labs.localhost:${PORT}`;
const SHOTS = new URL('../../../../docs/screenshots/content/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

/**
 * This script is a command-line tool: its whole output is the report an operator reads while it runs, and it runs
 * outside the request and job paths the observability logger serves (33 §8.2; the shared eslint config makes the
 * same carve-out for `kind: 'cli'`). It writes to stdout directly rather than through a logger it cannot load:
 * the file is plain `.mjs` run by `node`, and `@pantheons/observability` ships TypeScript source.
 * @param {string} line
 */
function report(line) {
  process.stdout.write(`${line}\n`);
}

/**
 * @param {string} sql
 * @returns {string}
 */
function psql(sql) {
  return execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-Atc', sql], {
    env: { ...process.env, PGPASSWORD: 'postgres' },
  }).toString().trim();
}

/**
 * A seed statement whose row already exists, or which a guard refuses, must not stop the screenshot run.
 * @param {string} sql
 * @returns {boolean}
 */
function trySql(sql) {
  try {
    psql(sql);
    return true;
  } catch (error) {
    report(`SKIP seed row: ${firstLine(error)}`);
    return false;
  }
}

/**
 * The first line of whatever a failed `execFileSync` threw: psql puts the message on stderr, Node on `message`.
 * @param {unknown} error
 * @returns {string}
 */
function firstLine(error) {
  const e = /** @type {{ stderr?: unknown; message?: unknown }} */ (error);
  const text = e?.stderr !== undefined && e.stderr !== null ? String(e.stderr) : String(e?.message ?? error);
  return text.split('\n')[0] ?? '';
}

const SEED_PREFIX = 'sample_';

function seed() {
  psql(`
    insert into iam.staff_members (user_id, display_name, team, status, started_on)
    select u.id, 'CANARY-STAFF-CONTENT', 'content', 'active', current_date
      from iam.users u
     where not exists (select 1 from iam.staff_members s where s.user_id = u.id)
     limit 1`);
  const owner = psql(`select id from iam.staff_members where status = 'active' order by created_at limit 1`);
  if (owner.length === 0) {
    report('SKIP seed: no staff member exists in the local database');
    return null;
  }
  trySql(`
    insert into content.diligence_documents
      (series_key, category, title, version_label, document_on, status_line, access_mode, jurisdiction, owner_staff_id, expected_on, status)
    values ('${SEED_PREFIX}soc2', 'security_attestation', 'Sample SOC 2 readiness summary', '2026-10', current_date - 20,
            'SOC 2 Type II: audit not started', 'public', null, '${owner}', current_date + 150, 'pending')
    on conflict (series_key, version_label) do nothing`);
  trySql(`
    insert into content.diligence_documents
      (series_key, category, title, version_label, document_on, status_line, access_mode, jurisdiction, owner_staff_id, expected_on, status)
    values ('${SEED_PREFIX}segregation', 'segregation', 'Sample data segregation note', 'v1', current_date - 40,
            'Sample note: being written, not published yet', 'signed_in_lab', null, '${owner}', current_date + 20, 'pending')
    on conflict (series_key, version_label) do nothing`);
  trySql(`
    insert into content.diligence_documents
      (series_key, category, title, version_label, document_on, status_line, access_mode, jurisdiction, owner_staff_id, expected_on, status)
    values ('${SEED_PREFIX}walkthrough', 'governance', 'Sample governance walkthrough', 'v1', null,
            'Walked through on a call with the account team', 'on_call', null, '${owner}', null, 'current')
    on conflict (series_key, version_label) do nothing`);
  trySql(`
    insert into content.diligence_documents
      (series_key, category, title, version_label, document_on, status_line, access_mode, jurisdiction, owner_staff_id, expected_on, status)
    values ('${SEED_PREFIX}pen_test', 'policy', 'Sample penetration test report', '2026-09', current_date - 60,
            'Sample report: expected after the next external test', 'nda_request', null, '${owner}', current_date + 30, 'pending')
    on conflict (series_key, version_label) do nothing`);
  trySql(`
    insert into content.diligence_documents
      (series_key, category, title, version_label, document_on, status_line, access_mode, jurisdiction, owner_staff_id, expected_on, status)
    values ('${SEED_PREFIX}classification_ca', 'classification_opinion', 'Sample classification opinion (Canada)', 'v1', null,
            'Classification opinion for Canada: expected January 2027', 'public', 'CA', '${owner}', current_date + 90, 'pending')
    on conflict (series_key, version_label) do nothing`);
  return owner;
}

/** The library is append-only (a document is withdrawn, never deleted), so the seed rows are withdrawn. */
function unseed() {
  psql(`update content.diligence_documents set status = 'withdrawn' where series_key like '${SEED_PREFIX}%' and status <> 'withdrawn'`);
}

const MAILPIT = 'http://127.0.0.1:54324';

/**
 * @param {string} email
 * @returns {Promise<{ tokenHash: string; type: string } | null>}
 */
async function latestLinkFor(email) {
  for (let i = 0; i < 60; i += 1) {
    const search = /** @type {{ messages?: { ID?: string }[] }} */ (
      await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=1`)).json());
    const id = search.messages?.[0]?.ID;
    if (id !== undefined) {
      const message = /** @type {{ HTML?: string; Text?: string }} */ (
        await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json());
      const m = /token=([0-9a-f]+)&(?:amp;)?type=(\w+)/.exec(message.HTML ?? message.Text ?? '');
      if (m?.[1] !== undefined && m[2] !== undefined) return { tokenHash: m[1], type: m[2] };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

/**
 * A synthetic lab admin so L-26 renders as a signed-in client team sees it: sign in by email link on the labs host
 * (which creates the user), then attach a membership of a synthetic lab org with the `lab_admin` role, which holds
 * `diligence:read` and `diligence:write` (23 §6.1).
 */
/**
 * @param {any} page a Playwright Page (playwright is loaded from the shared tool directory, so its types are absent)
 * @returns {Promise<boolean>}
 */
async function signInAsLabAdmin(page) {
  const email = `e2e-content-${Date.now()}@example.org`;
  await page.goto(`${LABS}/auth`);
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/auth\/check-email/);
  const link = await latestLinkFor(email);
  if (link === null) return false;
  const cookies = /** @type {{ name: string; value: string }[]} */ (await page.context().cookies(LABS));
  const attempt = cookies.find((c) => c.name === 'pa_si')?.value.split('.')[0];
  await page.goto(`${LABS}/api/auth/confirm?attempt=${attempt}&token_hash=${link.tokenHash}&type=${link.type}`);
  const userId = psql(`select id from iam.users order by first_signed_in_at desc limit 1`);
  const labOrgId = psql(`
    with existing as (select id from labs.lab_orgs where name = 'Sample Lab (synthetic)' limit 1),
         made as (
           insert into labs.lab_orgs (name, sector_label, data_region, status)
           select 'Sample Lab (synthetic)', 'frontier_lab', 'eu-west', 'active'
            where not exists (select 1 from existing)
           returning id)
    select id from made union all select id from existing limit 1`);
  psql(`
    insert into iam.lab_memberships (lab_org_id, user_id, role_id, project_scope, status, joined_at)
    select '${labOrgId}', '${userId}', r.id, 'all', 'active', now()
      from iam.roles r
     where r.code = 'lab_admin'
       and not exists (select 1 from iam.lab_memberships m where m.lab_org_id = '${labOrgId}' and m.user_id = '${userId}')`);
  psql(`update iam.users set actor_kinds_held = array['lab_member'] where id = '${userId}'`);
  return true;
}

/**
 * @param {any} page a Playwright Page
 * @param {string} name
 * @param {string} url
 */
async function shoot(page, name, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true });
  report(`SHOT ${name} ← ${url}`);
}

async function main() {
  const owner = seed();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? undefined });
  try {
    for (const [suffix, viewport] of [['desktop', DESKTOP], ['mobile', MOBILE]]) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      const page = await context.newPage();
      await shoot(page, `M-31-independence-${suffix}`, `${MARKETING}/labs/independence`);
      await shoot(page, `M-32-trust-${suffix}`, `${MARKETING}/trust`);
      await shoot(page, `S-17-cookies-${suffix}`, `${MARKETING}/legal/cookies`);
      await shoot(page, `S-18-subprocessors-${suffix}`, `${MARKETING}/legal/subprocessors`);
      // L-26 as a signed-in client team sees it; without a session the shell redirects to sign-in (S-05).
      const signedIn = await signInAsLabAdmin(page).catch((error) => {
        report(`SKIP lab sign-in: ${firstLine(error)}`);
        return false;
      });
      await shoot(page, `L-26-diligence-${suffix}${signedIn ? '' : '-signed-out'}`, `${LABS}/diligence`);
      // JavaScript off: every read page on this module works without it (23 §9, 37 §11).
      const noJs = await browser.newContext({ viewport, javaScriptEnabled: false, deviceScaleFactor: 1 });
      const plain = await noJs.newPage();
      if (suffix === 'desktop') await shoot(plain, 'M-32-trust-no-js-desktop', `${MARKETING}/trust`);
      await noJs.close();
      await context.close();
    }
  } finally {
    await browser.close();
    if (owner !== null) unseed();
  }
}

await main();
