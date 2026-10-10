/**
 * `pnpm seed --profile=<name>` (33 §3.5). Deterministic: the same `--seed` and `--at` produce the same ids.
 * Writes the seeded world to `tooling/seed/.out/<profile>.json` so capture scripts and e2e can find the ids
 * without parsing the log.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRuntime } from './composition';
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
const startAt = args.get('at') ?? '2026-10-10T09:00:00.000Z';
const outPath = args.get('out') ?? resolve(import.meta.dirname, '../.out', `${profile}.json`);

if (profile !== 'slice') {
  console.error(`unknown profile "${profile}". Available: slice`);
  process.exit(2);
}

console.log(`seed profile=${profile} seed=${seed} at=${startAt}`);
const rt = createRuntime({ seed, startAt });
const { steps, world } = sliceSteps(rt);
const outcomes = await runSteps(steps);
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
