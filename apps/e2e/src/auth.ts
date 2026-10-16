/**
 * Signing a persona in, per 33 §7.9: "personas sign in once per run through Supabase's admin
 * `generateLink` (local service key) and reuse stored `storageState`; staff personas complete TOTP
 * with their seeded secret."
 *
 * The flow mirrors what the product's own reference e2e script does (`modules/iam/test/e2e/auth.e2e.mjs`),
 * minus the mail catcher: the admin endpoint hands back the hashed token directly, so no email is read.
 *
 *   1. open `<surface>/auth` and submit the address, which sets the `pa_si` sign-in-attempt cookie
 *   2. ask Supabase's admin API for a magic link for that address, keeping only the token hash
 *   3. open `/api/auth/confirm?attempt=<pa_si prefix>&token_hash=…&type=…`, which the product turns
 *      into a session
 *   4. for a staff persona, answer the TOTP challenge with the seeded secret
 *
 * No secret is stored in this repository. `E2E_SUPABASE_URL` and `E2E_SUPABASE_ADMIN_KEY` come from
 * the environment, and are only ever pointed at a local or CI Supabase.
 *
 * The admin key is read from `E2E_SUPABASE_ADMIN_KEY` rather than from the product's own
 * `SUPABASE_AUTH_ADMIN_KEY`, and that is on purpose twice over. ADR-0016 and
 * `pantheons/admin-client-fence` confine the product's admin-key names to the two admin-port adapters;
 * a test harness reading that name would either trip the rule or need the fence widened, and the fence
 * is worth more than the convenience. The second reason is blunter: a separate name means a suite run
 * with a deployed environment's variables in scope cannot pick up a real service key.
 */
import { createHmac } from 'node:crypto';
import type { Page } from 'playwright/test';
import { personaEmail, personaTotpSecret, PERSONAS, type PersonaKey } from './personas.js';
import { origin } from './surfaces.js';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(
      `${name} is not set. The e2e suite signs personas in through Supabase's admin generateLink ` +
        `against the LOCAL stack (33 §7.9); start it with \`pnpm exec supabase start\` and export ` +
        `E2E_SUPABASE_URL and E2E_SUPABASE_ADMIN_KEY from \`supabase status\`.`,
    );
  }
  return value;
}

/** RFC 6238 TOTP over a base32 secret, for the staff TOTP challenge. */
export function totp(secretBase32: string, now: number = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = secretBase32.replace(/[\s=]/g, '').toUpperCase();
  let bits = '';
  for (const character of clean) {
    const index = alphabet.indexOf(character);
    if (index === -1) throw new Error(`not a base32 TOTP secret: ${JSON.stringify(secretBase32)}`);
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  const key = Buffer.from(bytes.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

/**
 * TOTP secrets this run enrolled, by persona. In memory only and never written anywhere: a factor is
 * enrolled once per persona per database, and the next run against a fresh stack enrols a new one.
 */
const secrets = new Map<PersonaKey, string>();

interface AdminLink {
  readonly tokenHash: string;
  readonly type: string;
}

/** Asks the local Supabase for a magic link and keeps only the token hash (never the full URL). */
async function adminLink(email: string): Promise<AdminLink> {
  const base = requireEnv('E2E_SUPABASE_URL').replace(/\/$/, '');
  const key = requireEnv('E2E_SUPABASE_ADMIN_KEY');
  const response = await fetch(`${base}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: key, authorization: `Bearer ${key}` },
    body: JSON.stringify({ type: 'magiclink', email }),
  });
  if (!response.ok) {
    throw new Error(`admin generate_link for ${email} answered ${response.status}: ${await response.text()}`);
  }
  const body: unknown = await response.json();
  const hashed = (body as { hashed_token?: unknown }).hashed_token;
  if (typeof hashed !== 'string' || hashed === '') {
    throw new Error(`admin generate_link for ${email} returned no hashed_token`);
  }
  return { tokenHash: hashed, type: 'magiclink' };
}

/**
 * Signs `persona` in on `page` and leaves it on whatever the product redirects to. Waits for visible
 * state at every step — never sleeps (33 §7.9).
 */
export async function signIn(page: Page, persona: PersonaKey): Promise<void> {
  const spec = PERSONAS[persona];
  const base = origin(spec.surface);
  const email = personaEmail(persona);

  await page.goto(`${base}/auth`);
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/\/auth\/check-email/);

  const { tokenHash, type } = await adminLink(email);
  const cookies = await page.context().cookies(base);
  const attempt = cookies.find((c) => c.name === 'pa_si')?.value.split('.')[0];
  if (attempt === undefined) throw new Error('no pa_si sign-in-attempt cookie after submitting the address');
  await page.goto(`${base}/api/auth/confirm?attempt=${attempt}&token_hash=${tokenHash}&type=${type}`);

  if (spec.totp) await completeTotp(page, persona);
}

/**
 * Second factor for a staff persona, by enrolling if the account has no factor yet and by answering
 * the challenge if it has.
 *
 * Enrolment lives here rather than in the seeder on purpose. MFA factors are GoTrue's
 * (`auth.mfa_factors`), which 10 §1 lists as an upstream the system does not own, so there is no
 * column for the seeder to write and a "seeded secret" could only ever be a value that does not
 * work. The product already has the one correct path — S-04, which staff are *forced* through on
 * first sign-in (10 §8) — so the suite walks it, keeps the secret for the run, and gets the enrolment
 * path exercised instead of bypassed.
 *
 * The selectors are the product's own and are the ones `modules/iam/test/e2e/auth.e2e.mjs` already
 * drives: `totp-secret` is the single test id S-04 exposes because a shared secret is not a role or a
 * label (33 §7.9's "stable `data-testid`s only where roles and labels are not enough").
 *
 * UNVERIFIED in this container: there is no GoTrue here (no Docker, so the local `auth` schema is a
 * stub with `auth.users` only), so this has not been run. It is why the three `ops_*` golden actions
 * are `test.fixme` naming GoTrue rather than naming the seeder.
 */
async function completeTotp(page: Page, persona: PersonaKey): Promise<void> {
  await page.waitForURL(/\/auth\/mfa/);
  const supplied = personaTotpSecret(persona);

  if (page.url().includes('/auth/mfa/setup')) {
    // No factor yet: enrol. S-04 renders the shared secret, which becomes this run's secret.
    const secret = (await page.getByTestId('totp-secret').textContent({ timeout: 15_000 }))?.trim();
    if (secret === undefined || secret === '') {
      throw new Error(`S-04 rendered no TOTP secret for ${persona}; cannot enrol a second factor`);
    }
    await page.getByLabel('6-digit code from the app').fill(totp(secret));
    await page.getByRole('button', { name: /verify|continue|confirm/i }).click();
    // S-04 hands over ten recovery codes before it lets anyone past (10 §8).
    await page.getByText('Save your recovery codes').waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: /continue|done|saved/i }).click();
    secrets.set(persona, secret);
  } else {
    const secret = supplied ?? secrets.get(persona);
    if (secret === undefined) {
      throw new Error(
        `${persona} has an enrolled TOTP factor but this run holds no secret for it. A factor lives in ` +
          `GoTrue's auth.mfa_factors, which neither this suite nor the seeder owns, so a pre-enrolled ` +
          `account can only be signed in with E2E_PERSONA_${persona.toUpperCase()}_TOTP_SECRET. On a ` +
          `fresh local Supabase the account has no factor and the suite enrols it through S-04 itself.`,
      );
    }
    await page.getByLabel('6-digit code').fill(totp(secret));
    await page.getByRole('button', { name: /verify|continue/i }).click();
  }
  await page.waitForURL((candidate) => !candidate.pathname.includes('/auth/'));
}
