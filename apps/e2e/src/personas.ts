/**
 * The persona contract between this suite and the `e2e` seed profile (33 §3.5, §7.9).
 *
 * 33 §3.5 defines the profile as "`demo` plus fixed personas with stored login states for Playwright",
 * and `main.yml` calls `pnpm run --if-present seed --profile=e2e`. Neither `e2e` nor `demo` exists in
 * `tooling/seed` today (only `minimal` and `slice`), so every persona below resolves to nothing and the
 * tests that need one are marked `test.fixme` with that blocker named in the title.
 *
 * Two deliberate choices:
 *
 *  1. **No addresses are hard-coded here.** A persona's address comes from the environment
 *     (`E2E_PERSONA_<KEY>_EMAIL`). An absent one throws `MissingPersona`, which names the persona, the
 *     variable and the seed profile — so a suite run against an unseeded stack says what is missing
 *     instead of failing on a selector thirty lines later. No credential of any kind is in this repo.
 *  2. **The suite produces `storageState`, not the seeder.** §3.5's phrase "stored login states" is
 *     read as the seeder guaranteeing stable identities, not as it writing Playwright state files: a
 *     stored state holds a short-lived access token, so a file written at seed time is stale by the
 *     time the suite runs. The `setup` project signs each persona in once per run through Supabase's
 *     admin `generateLink` (§7.9) and writes the state under `E2E_STATE_DIR`.
 *
 * `world` on each persona is what the seeded world must contain for that persona's golden action to be
 * performable. It is prose on purpose: it is the request to whoever owns the seeder, and it is quoted
 * back in the failure message when a persona cannot act.
 */

export const PERSONA_KEYS = [
  'applicant',
  'practitioner',
  'referee',
  'lab_admin',
  'ops_pay_preparer',
  'ops_pay_approver',
  'ops_standards',
] as const;

export type PersonaKey = (typeof PERSONA_KEYS)[number];

export interface PersonaSpec {
  readonly key: PersonaKey;
  /** Which shell this persona signs in to. */
  readonly surface: 'app' | 'labs' | 'ops';
  /** True for staff, who are forced through TOTP at sign-in (10 §8); needs a seeded TOTP secret. */
  readonly totp: boolean;
  /** The §7.9 golden action this persona exists to perform. */
  readonly goldenAction: string;
  /** What the seeded world must contain for that action to be performable. */
  readonly world: readonly string[];
}

/**
 * The seven personas the `smoke`, `privacy` and `resilience` projects need. Ordered as 33 §7.9 lists
 * the golden actions: "apply, open and submit a brief, review, approve a pay run as two staff, publish
 * a Standard release, accept a delivery".
 */
export const PERSONAS: Readonly<Record<PersonaKey, PersonaSpec>> = {
  applicant: {
    key: 'applicant',
    surface: 'app',
    totp: false,
    goldenAction: 'apply (E-01 Start application)',
    world: [
      'an account with a confirmed address and no application yet',
      'one published engagement listing (M-05) that is open to applications, whose eligibility the persona meets',
      'the panel the engagement belongs to open in the persona’s declared country',
    ],
  },
  practitioner: {
    key: 'practitioner',
    surface: 'app',
    totp: false,
    goldenAction: 'open and submit a brief (W-01 → W-03)',
    world: [
      'vetted, in Good Standing, placed on one engagement',
      'one brief assigned and unanswered, of a brief type whose workspace renders (modules/work brief-types)',
      'the engagement’s Standards release published and the training module marked complete, so the workspace is not gated',
      'every direct-identifier field carrying a canary token, as `minimal` already does (needed by `privacy`)',
    ],
  },
  referee: {
    key: 'referee',
    surface: 'app',
    totp: false,
    goldenAction: 'review (a referee verdict on another practitioner’s submitted work)',
    world: [
      'referee level on the same engagement as the `practitioner` persona',
      'one submitted answer from `practitioner` queued for review and not yet reviewed',
    ],
  },
  lab_admin: {
    key: 'lab_admin',
    surface: 'labs',
    totp: false,
    goldenAction: 'accept a delivery (L-?? delivery batch acceptance)',
    world: [
      'tenant admin of exactly one tenant — "Example Lab A" as `minimal` names it, never both tenants, so cross-tenant reads stay testable',
      'one project in delivery with one batch awaiting acceptance',
      'a panel of at least two practitioners visible to the tenant, one of them the `practitioner` persona, so the canary scan has something to find if pseudonymity breaks',
    ],
  },
  ops_pay_preparer: {
    key: 'ops_pay_preparer',
    surface: 'ops',
    totp: true,
    goldenAction: 'prepare a pay run (first half of "approve a pay run as two staff")',
    world: [
      'staff with the pay-preparer role and a seeded TOTP secret',
      'one pay cycle closed with at least two pay lines and no approval yet',
    ],
  },
  ops_pay_approver: {
    key: 'ops_pay_approver',
    surface: 'ops',
    totp: true,
    goldenAction: 'approve a pay run (second half; a different person, 25 §4.12 separation of duties)',
    world: [
      'staff with the pay-approver role and a seeded TOTP secret',
      'a DIFFERENT natural person from `ops_pay_preparer` — the same account for both would make the separation-of-duties assertion vacuous',
    ],
  },
  ops_standards: {
    key: 'ops_standards',
    surface: 'ops',
    totp: true,
    goldenAction: 'publish a Standard release',
    world: [
      'staff with the standards-publishing role and a seeded TOTP secret',
      'one Standard in draft on the same engagement as the `practitioner` persona, ready to publish',
    ],
  },
};

export class MissingPersona extends Error {
  constructor(key: PersonaKey, variable: string) {
    super(
      [
        `persona "${key}" is not configured: ${variable} is not set.`,
        `This suite does not invent fixtures. The persona comes from the \`e2e\` seed profile`,
        `(33 §3.5: "\`demo\` plus fixed personas with stored login states for Playwright"), which does not`,
        `exist in tooling/seed yet — \`seed --profile=e2e\` in main.yml is a silent no-op.`,
        `Needed for: ${PERSONAS[key].goldenAction}.`,
        `World: ${PERSONAS[key].world.join('; ')}.`,
      ].join(' '),
    );
    this.name = 'MissingPersona';
  }
}

function envName(key: PersonaKey, suffix: string): string {
  return `E2E_PERSONA_${key.toUpperCase()}_${suffix}`;
}

/** The persona's sign-in address, from the environment. Throws `MissingPersona` when unseeded. */
export function personaEmail(key: PersonaKey): string {
  const name = envName(key, 'EMAIL');
  const value = process.env[name];
  if (value === undefined || value === '') throw new MissingPersona(key, name);
  return value;
}

/** A staff persona's seeded TOTP secret (base32), from the environment. */
export function personaTotpSecret(key: PersonaKey): string {
  const name = envName(key, 'TOTP_SECRET');
  const value = process.env[name];
  if (value === undefined || value === '') throw new MissingPersona(key, name);
  return value;
}

/** True when every persona this suite needs is configured. Used only to word skip reasons. */
export function personasConfigured(): boolean {
  return PERSONA_KEYS.every((key) => {
    const email = process.env[envName(key, 'EMAIL')];
    if (email === undefined || email === '') return false;
    if (!PERSONAS[key].totp) return true;
    const secret = process.env[envName(key, 'TOTP_SECRET')];
    return secret !== undefined && secret !== '';
  });
}
