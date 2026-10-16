/**
 * Reads the dotenv file the seeder writes beside the world it builds.
 *
 * The seeder owns persona identity; this suite never constructs an address. That is not a style
 * preference, it is a defect that was already queued: a persona's address is
 * `canary-<key>-<seedtag>@example.test`, and the seed tag is there because a persona KEY is the same
 * in every profile while the user id is derived from the run seed — so `minimal` and `e2e` would claim
 * the same address under different user ids, and `uq_contact_points__kind_value_sha256` admits only
 * one. `main.yml` seeds `minimal` and then `e2e` against the same local Supabase, so a constructed
 * address would have failed there and nowhere else.
 *
 * Precedence: a real environment variable always wins over the file, so a run can point at one persona
 * by hand without editing anything. The file is optional; absent, `MissingPersona` says so.
 *
 * Deliberately no dotenv dependency. The format is `NAME=value` with optional quotes, which is nine
 * lines to parse, and a test harness that drives the browser only (33 §2.3) should not grow a
 * dependency for it.
 */
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

const here = dirname(new URL(import.meta.url).pathname);
const repoRoot = resolve(here, '..', '..', '..');

/** Which seed profile's dotenv to read. 33 §3.5 names the profile for Playwright `e2e`. */
const PROFILE = process.env['E2E_SEED_PROFILE'] ?? 'e2e';

function seedEnvPath(): string {
  const given = process.env['E2E_SEED_ENV'];
  if (given !== undefined && given !== '') return isAbsolute(given) ? given : resolve(repoRoot, given);
  return resolve(repoRoot, 'tooling', 'seed', '.out', `${PROFILE}.env`);
}

function parse(text: string): Readonly<Record<string, string>> {
  const values: Record<string, string> = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const name = line.slice(0, at).trim();
    let value = line.slice(at + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    values[name] = value;
  }
  return values;
}

let cached: Readonly<Record<string, string>> | undefined;
let cachedPath = '';

function seedEnv(): Readonly<Record<string, string>> {
  const path = seedEnvPath();
  if (cached !== undefined && cachedPath === path) return cached;
  cachedPath = path;
  try {
    cached = parse(readFileSync(path, 'utf8'));
  } catch {
    cached = {};
  }
  return cached;
}

/** Where the suite looked, for the failure message when a persona is missing. */
export function seedEnvLocation(): string {
  return seedEnvPath();
}

/** A real environment variable, else the seeder's dotenv, else undefined. */
export function seeded(name: string): string | undefined {
  const fromEnv = process.env[name];
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  const fromFile = seedEnv()[name];
  return fromFile === undefined || fromFile === '' ? undefined : fromFile;
}
