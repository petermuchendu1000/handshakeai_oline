/**
 * Where the suite points and what starts the server under test.
 *
 * 33 §7.9 runs the e2e suite "against the OpenNext build in workerd (`opennextjs-cloudflare preview`)
 * with the local Supabase and the `e2e` seed". Two of those three are not available yet, and this file
 * says so rather than pretending otherwise:
 *
 *   - `E2E_WEB_SERVER=dev` (the default) runs `next dev`. This is the only mode that has been measured
 *     end to end, and it is what the suite was proven against.
 *   - `E2E_WEB_SERVER=preview` runs `opennextjs-cloudflare preview`, which is what §7.9 asks for. It is
 *     wired here but NOT yet verified, so no workflow selects it. Whoever first gets a green run in
 *     workerd should make it the default and delete this paragraph.
 *   - `E2E_WEB_SERVER=none` starts nothing and uses `E2E_BASE_URL` as it stands.
 *
 * Nothing here holds a credential. The Supabase service key, the persona addresses and the TOTP secrets
 * are read from the environment at the point of use (`personas.ts`, `auth.ts`).
 */

/** `localhost` is the marketing host (33 §3.4); the other three surfaces are sub-domains of it. */
const DEFAULT_PORT = '3000';

export type WebServerMode = 'dev' | 'preview' | 'none';

function webServerMode(): WebServerMode {
  const raw = process.env['E2E_WEB_SERVER'];
  if (raw === undefined || raw === '') return 'dev';
  if (raw === 'dev' || raw === 'preview' || raw === 'none') return raw;
  throw new Error(`E2E_WEB_SERVER must be dev, preview or none (got ${JSON.stringify(raw)})`);
}

export const PORT = process.env['E2E_PORT'] ?? DEFAULT_PORT;

/** Origin of the marketing surface. Every other surface is derived from it in `surfaces.ts`. */
export const BASE_URL = process.env['E2E_BASE_URL'] ?? `http://localhost:${PORT}`;

export const WEB_SERVER: WebServerMode = webServerMode();

/**
 * Chromium binary to launch, when the installed browser does not match the `playwright` version this
 * package pins. Playwright 1.63 resolves chromium build 1243; a container that has only an older build
 * sets `E2E_CHROMIUM_PATH=/opt/pw-browsers/chromium` and Playwright uses it as given. Unset — which is
 * the case in CI, where `playwright install` has run — Playwright resolves the browser itself.
 */
export const CHROMIUM_PATH = process.env['E2E_CHROMIUM_PATH'];

/** Directory for per-persona `storageState` files produced by the sign-in helper. */
export const STATE_DIR = process.env['E2E_STATE_DIR'] ?? '.auth';

/** True when the suite is running on CI (retry once and report flakes, 33 §7.12). */
export const IS_CI = process.env['CI'] === 'true' || process.env['CI'] === '1';
