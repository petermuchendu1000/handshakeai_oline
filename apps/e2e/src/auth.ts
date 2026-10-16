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

  if (spec.totp) {
    await page.waitForURL(/\/auth\/mfa/);
    await page.getByLabel(/code/i).fill(totp(personaTotpSecret(persona)));
    await page.getByRole('button', { name: /verify|continue/i }).click();
    await page.waitForURL((candidate) => !candidate.pathname.includes('/auth/'));
  }
}
