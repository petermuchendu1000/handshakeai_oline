/**
 * `pnpm seed --profile=<name>` (33 §3.5). Deterministic: the same `--seed` and `--at` produce the same ids.
 * Writes the seeded world to `tooling/seed/.out/<profile>.json` so capture scripts and e2e can find the ids
 * without parsing the log.
 *
 * Profiles: `minimal` (§3.5's "reference data, two tenants, one persona per actor kind"; what the `db` job of
 * `pr.yml` and `main.yml` seeds before `turbo run test:int`) and `slice` (the vertical slice of 90 §7, which the
 * documents do not describe but which the capture scripts and the screenshot runs depend on). `preview` and `e2e`
 * are specified in §3.5 and not implemented; asking for one says so rather than silently seeding something else.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRuntime, type SeedRuntime } from './composition';
import type { Persona } from './personas';
import { bootstrapSteps } from './profiles/bootstrap';
import { previewSteps } from './profiles/preview';
import { e2eDotenv, e2eSteps, type E2eWorld } from './profiles/e2e';
import { minimalSteps } from './profiles/minimal';
import { sliceSteps } from './profiles/slice';
import { printSummary, runSteps, type Step } from './steps';

/** Every profile produces its steps and a world; the world's personas are written out in one shape for all of them. */
type ProfileFactory = (rt: SeedRuntime) => { steps: readonly Step[]; world: { personas: Record<string, Persona> } };

const PROFILES: Readonly<Record<string, ProfileFactory>> = { minimal: minimalSteps, preview: previewSteps, e2e: e2eSteps, slice: sliceSteps };

/**
 * Specified in 33 §3.5 but not built; named here so an unknown-profile message tells the whole truth. All four
 * profiles now exist, so it is empty, kept because the next profile the documents specify should land here
 * before it lands in `PROFILES`, rather than answering "unknown profile" as if the documents had never named it.
 *
 * `preview` and `e2e` are only partly built, which is deliberate and visible rather than quiet: the areas and
 * personas they cannot supply are steps that FAIL naming the fixtures they owe and the defect that blocks them,
 * so each profile's summary is its own work list and its exit code stays 1 until the world is whole. See the
 * headers of `profiles/preview.ts` and `profiles/e2e.ts`.
 */
const SPECIFIED_BUT_UNBUILT: Readonly<Record<string, string>> = {};

const args = new Map(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, ...v] = a.replace(/^--/, '').split('=');
      return [k as string, v.join('=') || 'true'];
    }),
);

const profile = args.get('profile') ?? 'slice';
const seed = args.get('seed') ?? `pantheons-${profile}-v1`;
/**
 * The injected clock's start instant. Reference data seeded by the migrations records `effective_from = now()`,
 * so a clock fixed in the past cannot resolve a single parameter (`PLATFORM.PARAMETER_MISSING`): the default is
 * therefore the next whole minute from the wall clock, and `--at` pins it for a reproducible run. Once the
 * parameter migrations seed a fixed historical `effective_from`, the default can become a constant.
 */
const startAt = args.get('at') ?? new Date(Math.ceil(Date.now() / 60_000) * 60_000).toISOString();
const outPath = args.get('out') ?? resolve(import.meta.dirname, '../.out', `${profile}.json`);

const factory = PROFILES[profile];
if (!factory) {
  const owed = SPECIFIED_BUT_UNBUILT[profile];
  console.error(
    owed
      ? `profile "${profile}" is specified in 33 §3.5 but not implemented: it owes ${owed}. Available: ${Object.keys(PROFILES).join(', ')}`
      : `unknown profile "${profile}". Available: ${Object.keys(PROFILES).join(', ')} (33 §3.5 also specifies ${Object.keys(SPECIFIED_BUT_UNBUILT).join(' and ')}, which are not implemented)`,
  );
  process.exit(2);
}

console.log(`seed profile=${profile} seed=${seed} at=${startAt}`);
const rt = createRuntime({ seed, startAt });
const { steps, world } = factory(rt);
/**
 * The release-sync catalogues run first, before any fixture. They are reference data, not fixtures: without them
 * `comms.templates` is empty and no message of any kind can be rendered or sent, and `support.contact_routes` is
 * empty so E-53 has no topics. See `profiles/bootstrap.ts`.
 */
const outcomes = await runSteps([...bootstrapSteps(rt), ...steps]);
await rt.close();
printSummary(outcomes);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(
  outPath,
  `${JSON.stringify(
    {
      profile,
      seed,
      startAt,
      world: { ...world, personas: Object.fromEntries(Object.entries(world.personas).map(([k, v]) => [k, { key: v.key, email: v.email, userId: v.userId, practitionerId: v.practitionerId ?? null }])) },
      steps: outcomes,
    },
    null,
    2,
  )}\n`,
);
console.log(`\nworld written to ${outPath}`);

/**
 * `e2e` also writes the dotenv `apps/e2e` reads. The harness resolves every persona from
 * `E2E_PERSONA_<KEY>_EMAIL` and throws `MissingPersona`, naming the persona, the variable and the golden action
 * it blocks, when one is absent, so a partial file is a legible outcome on its side and an informative one:
 * a test whose persona exists fails on the product, and a test whose persona does not says which it needed.
 *
 * Addresses only. No `storageState` (it holds a short-lived token, so one written here is stale before the suite
 * runs, §7.9 has the harness sign each persona in per run through admin `generateLink`) and no TOTP secret
 * (a factor belongs to Supabase Auth, 10 §1, and `iam` has no column for one).
 */
if (profile === 'e2e') {
  const envPath = resolve(dirname(outPath), `${profile}.env`);
  writeFileSync(envPath, e2eDotenv(world as E2eWorld));
  console.log(`persona addresses written to ${envPath}`);
}
/**
 * Non-zero on a FAILED step only, never on a SKIP.
 *
 * A skip is a gap this profile already knows about and names (a §3.5 `preview` area or an `e2e` persona blocked on a
 * defect or a founder decision); a failure is the seeder breaking. Exiting 1 on a skip conflated the two, and it
 * broke CI rather than informing it: the `e2e` job of `pr.yml` runs `seed --profile=e2e` inside a `bash -e` step,
 * so a scorecard exit of 1 aborted the step before Playwright ran and the job died reporting that
 * `.enforcement/playwright.json` was missing, a confusing symptom two steps away from its cause.
 *
 * The summary still carries every skip and its blocker, so nothing is hidden; what changed is that the exit code
 * now answers one question, "did the seeder do what it can do", which is the only question a caller can act on.
 */
process.exit(outcomes.some((o) => o.status === 'failed') ? 1 : 0);
