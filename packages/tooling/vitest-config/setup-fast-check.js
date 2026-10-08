// @ts-check
/**
 * fast-check global settings (33 §7.4): 100 runs on pull requests, FC_NUM_RUNS=10000 in weekly.yml,
 * FC_SEED to replay a failure. Every failure prints seed and path, which go into
 * test/property/regressions.json of the package that failed.
 */
import fc from 'fast-check';

const numRuns = Number.parseInt(process.env['FC_NUM_RUNS'] ?? '100', 10);
const seedText = process.env['FC_SEED'];

fc.configureGlobal({
  numRuns: Number.isFinite(numRuns) && numRuns > 0 ? numRuns : 100,
  ...(seedText !== undefined && seedText !== '' ? { seed: Number.parseInt(seedText, 10) } : {}),
});
