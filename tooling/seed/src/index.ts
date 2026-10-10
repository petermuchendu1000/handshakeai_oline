/** @pantheons/seed: the deterministic seeder (33 §3.5). Entry point for CI: `pnpm seed --profile=slice`. */
export { createRuntime, type DrainSummary, type SeedRuntime } from './composition';
export { SeedClock, SeededPrng, seedIds } from './determinism';
export { createPersona, bindPractitioner, type Persona, type PersonaSpec } from './personas';
export { runSteps, printSummary, StepContext, StepFailure, type Step, type StepOutcome } from './steps';
export { sliceSteps, type SliceWorld } from './profiles/slice';
