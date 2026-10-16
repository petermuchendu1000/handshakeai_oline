/**
 * `@pantheons/release` (33 §2.2 `tooling/release/`): the release artefacts CI builds and posts.
 * The two CLIs are `src/cli-manifest.ts` and `src/cli-enforcement.ts`; this surface is the pure parts, so a test
 * or another tool can build and check either file without importing any module package.
 */
export {
  REMOVE_BY_WARNING_DAYS,
  buildManifest,
  checkManifest,
  releaseOf,
  type ManifestBriefType,
  type ManifestCheck,
  type ManifestContactRoute,
  type ManifestFlag,
  type ManifestNotificationType,
  type ManifestSchedule,
  type ReleaseManifest,
  type UnboundCatalogue,
} from './manifest.ts';
export {
  MAX_RESULTS,
  TEST_ID,
  buildResultsFile,
  checkResultsFile,
  mergeOutcome,
  mergeResults,
  normaliseTestId,
  parsePlaywright,
  parseTap,
  parseVitest,
  splitByRegistered,
  testIdOf,
  type RegisteredSplit,
  type EnforcementResult,
  type EnforcementResultsFile,
  type Outcome,
  type ReporterInput,
} from './enforcement.ts';
