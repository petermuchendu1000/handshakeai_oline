/**
 * `pnpm seed --profile=<name>` (33 §3.5). Deterministic: the same `--seed` and `--at` produce the same ids.
 * Writes the seeded world to `tooling/seed/.out/<profile>.json` so capture scripts and e2e can find the ids
 * without parsing the log.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRuntime } from './composition';
import { bootstrapSteps } from './profiles/bootstrap';
import { sliceSteps } from './profiles/slice';
import { printSummary, runSteps } from './steps';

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

if (profile !== 'slice') {
  console.error(`unknown profile "${profile}". Available: slice`);
  process.exit(2);
}

console.log(`seed profile=${profile} seed=${seed} at=${startAt}`);
const rt = createRuntime({ seed, startAt });
const { steps, world } = sliceSteps(rt);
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
