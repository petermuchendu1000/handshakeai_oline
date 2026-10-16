/**
 * `pnpm seed --profile=<name>` (33 §3.5). Deterministic: the same `--seed` and `--at` produce the same ids.
 * Writes the seeded world to `tooling/seed/.out/<profile>.json` so capture scripts and e2e can find the ids
 * without parsing the log.
 *
 * Profiles: `minimal` (§3.5's "reference data, two tenants, one persona per actor kind"; what the `db` job of
 * `pr.yml` and `main.yml` seeds before `turbo run test:int`) and `slice` (the vertical slice of 90 §7, which the
 * documents do not describe but which the capture scripts and the screenshot runs depend on). `demo` and `e2e`
 * are specified in §3.5 and not implemented; asking for one says so rather than silently seeding something else.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRuntime, type SeedRuntime } from './composition';
import type { Persona } from './personas';
import { bootstrapSteps } from './profiles/bootstrap';
import { demoSteps } from './profiles/demo';
import { minimalSteps } from './profiles/minimal';
import { sliceSteps } from './profiles/slice';
import { printSummary, runSteps, type Step } from './steps';

/** Every profile produces its steps and a world; the world's personas are written out in one shape for all of them. */
type ProfileFactory = (rt: SeedRuntime) => { steps: readonly Step[]; world: { personas: Record<string, Persona> } };

const PROFILES: Readonly<Record<string, ProfileFactory>> = { minimal: minimalSteps, demo: demoSteps, slice: sliceSteps };

/**
 * Specified in 33 §3.5 but not built; named here so an unknown-profile message tells the whole truth.
 *
 * `demo` has left this list and is only partly built, which is deliberate and visible rather than quiet: three of
 * its six §3.5 areas are steps that FAIL naming the fixtures they owe and the defect that blocks them, so the
 * profile's summary is the work list and its exit code stays 1 until the world is whole. See `profiles/demo.ts`.
 */
const SPECIFIED_BUT_UNBUILT: Readonly<Record<string, string>> = {
  e2e: '`demo` plus fixed personas with stored Playwright login states, which needs `apps/e2e` to exist',
};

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
process.exit(outcomes.some((o) => o.status === 'failed') ? 1 : 0);
