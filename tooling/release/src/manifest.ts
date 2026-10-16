/**
 * `release-manifest.json`: the build manifest of the two-phase release sync (33 §11.3 row "Build manifest",
 * 36 §3 "Release manifest file", ADR-0032 decision 4). Pure shapes and the internal-consistency check; the
 * collection of the parts from the running release's code is `collect.ts` and the CLI is `cli-manifest.ts`.
 *
 * WHERE EVERY FIELD COMES FROM. There is no zod schema for this file in the consumer: `main.yml` and
 * `deploy-production.yml` post it with `--body-file release-manifest.json` to `platform.release_preflight` and
 * `platform.release_sync`, and both resolve to `path: 'workflow'` in
 * `apps/web/src/server/job-dispatch.ts`, where `apps/web/app/api/jobs/[...job]/route.ts` calls
 * `resolved.run(run.correlationId)` — the parsed `payload` is never handed to the flow. The platform runtime says
 * so in its own words ("the job door passes no request body to a flow",
 * `apps/web/src/server/platform-runtime.ts`). So the shape below is NOT invented either: every part is named by
 * 33 §11.3 and every field inside a part is copied verbatim from the declaration the owning module already holds
 * in code, with the spelling of the zod input of the command that owns that catalogue:
 *
 *   | Part                 | 33 §11.3 names it as          | Field spelling comes from                                      |
 *   |----------------------|-------------------------------|----------------------------------------------------------------|
 *   | `release`            | "the release SHA"             | 33 §11.5 (short SHA, 7 characters, `RELEASE_SHA`);              |
 *   |                      |                               | `platform.SyncSchedules.input.release` (min 3, max 40)          |
 *   | `gitCommitSha`       | "the commit SHA" (§5.3 / §7.2)| `content.SyncContentRelease.input.gitCommitSha` (40 hex)        |
 *   | `schedules`          | "schedules (`jobs.ts`)"       | `platform.SyncSchedules.input.declarations[]`                   |
 *   |                      |                               | (`modules/platform/src/commands/dispatch.ts`)                   |
 *   | `flags`              | "flags (`flags.ts`)"          | `FlagDeclaration` (`packages/kernel/src/flags.ts`) + its key    |
 *   | `briefTypes`         | "brief-type plugin hashes (15)"| `BriefTypePlugin` (`@pantheons/work/client` `PLUGINS`)          |
 *   | `notificationTypes`  | "notification types (22)"     | `comms.CATALOGUE_ROWS[]` (`@pantheons/comms`)                   |
 *   | `contactRoutes`      | "contact routes (24)"         | `support.CONTACT_ROUTES[]` (`@pantheons/support`)               |
 *   | `unbound`            | —                             | `UnboundCatalogue` (`apps/web/src/server/platform-runtime.ts`)  |
 *
 * WHAT IS DELIBERATELY NOT HERE.
 *   - `environment`. One manifest is built once in `main.yml`'s `build-test` job and posted to BOTH staging and
 *     production ("build once, promote", ADR-0032 decision 1), so a target environment in the file would be wrong
 *     for one of them. `platform.SyncSchedules` gets it from `getServerEnv().ENVIRONMENT` instead.
 *   - A generated-at timestamp. Each part is "idempotent by release SHA" (ADR-0032 decision 4); a timestamp would
 *     make two builds of one SHA produce two different manifests for no gain.
 *   - `briefTypes[].pluginSha256`, although 33 §11.3 says "brief-type plugin hashes". The only thing that computes
 *     it is `registryEntry()` in `modules/work/src/domain/brief-types/registry.ts`, which is exported from neither
 *     `@pantheons/work` nor `@pantheons/work/client`, so it cannot be read from outside module 15. The hash check
 *     the preflight needs happens inside `work.SyncBriefTypeRegistry` anyway, which recomputes it from `PLUGINS`.
 *   - the metric-consumer and content parts. They are reported in `unbound` with the reason, in the shape
 *     `platform-runtime.ts` already uses, rather than shipped empty: a part that reports `applied` over nothing is
 *     the false green `modules/platform/src/flows/release.ts` exists to prevent.
 */

/** One `platform.schedules` row, exactly as `platform.SyncSchedules.input.declarations[]` accepts it. */
export interface ManifestSchedule {
  readonly jobName: string;
  readonly cron: string;
  readonly kind: 'short' | 'workflow';
  readonly maxRuntimeSeconds: number;
  readonly isCommitmentCritical: boolean;
  readonly environmentScope: 'production' | 'all';
  readonly ownerModule: string;
}

/** One declared flag: its key plus the `FlagDeclaration` fields of `packages/kernel/src/flags.ts`. */
export interface ManifestFlag {
  readonly key: string;
  readonly kind: 'release' | 'kill_switch' | 'experiment' | 'ops';
  readonly owner: string;
  readonly default: boolean | string;
  readonly description: string;
  /** Required for `release` flags (33 §12.1). */
  readonly removeBy?: string;
  /** Required for `kill_switch` flags (33 §12.1). */
  readonly safeState?: boolean;
  readonly pages?: readonly string[];
}

/** One brief-type plugin version this release carries (`BriefTypePlugin`, `@pantheons/work/client`). */
export interface ManifestBriefType {
  readonly code: string;
  readonly version: string;
  readonly major: number;
  readonly rendererKey: string;
  readonly validatorKey: string;
}

/** One notification type (`comms.CATALOGUE_ROWS[]`); the channels are what a published template is needed for. */
export interface ManifestNotificationType {
  readonly key: string;
  readonly status: string;
  readonly defaultChannels: readonly string[];
  readonly allowedChannels: readonly string[];
  readonly commitments: readonly string[];
}

/** One contact route (`support.CONTACT_ROUTES[]`); `slaClockCode` is what the preflight resolves against 26. */
export interface ManifestContactRoute {
  readonly key: string;
  readonly audience: string;
  readonly slaClockCode: string | null;
  readonly defaultTeam: string;
}

/**
 * A catalogue this release cannot install, and why. Same three fields as `UnboundCatalogue` in
 * `apps/web/src/server/platform-runtime.ts`, so the manifest and the release outcome name a gap the same way.
 */
export interface UnboundCatalogue {
  readonly catalogue: string;
  readonly command: string;
  readonly reason: string;
}

export interface ReleaseManifest {
  readonly release: string;
  readonly gitCommitSha: string;
  readonly schedules: readonly ManifestSchedule[];
  readonly flags: readonly ManifestFlag[];
  readonly briefTypes: readonly ManifestBriefType[];
  readonly notificationTypes: readonly ManifestNotificationType[];
  readonly contactRoutes: readonly ManifestContactRoute[];
  readonly unbound: readonly UnboundCatalogue[];
}

export interface ManifestCheck {
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

/** `platform.SyncSchedules`' own `declaration.jobName` pattern (`ck_job_runs__job_name`). */
const JOB_NAME = /^[a-z_]+\.[a-z_]+$/;
/** `platform.SyncSchedules`' own `declaration.ownerModule` pattern. */
const OWNER_MODULE = /^[a-z_]+$/;
/** `packages/kernel/src/flags.ts` `FLAG_KEY_PATTERN`. */
const FLAG_KEY = /^[a-z_]+\.[a-z_]+$/;
/** `content.SyncContentRelease.input.gitCommitSha` and `ops.RecordEnforcementTests.input.commitSha`. */
const FULL_SHA = /^[0-9a-f]{40}$/;
const CIVIL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 33 §11.5: the release ID is the short SHA, 7 characters. */
export const releaseOf = (gitCommitSha: string): string => gitCommitSha.slice(0, 7);

/** 33 §12.1 rule 2: no experiments on pay, rates, notices, Standing or appeals. */
const NO_EXPERIMENT_OWNERS: ReadonlySet<string> = new Set(['pay', 'standing']);

/** 33 §12.1: CI warns 14 days before a release flag's `removeBy` and fails after it. */
export const REMOVE_BY_WARNING_DAYS = 14;
const DAY_MS = 86_400_000;

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) dupes.add(v);
    seen.add(v);
  }
  return [...dupes].sort();
}

/**
 * "Build fails on an internally inconsistent manifest" (33 §11.3). Inconsistent means one of three things, and
 * nothing else is asserted here:
 *
 *   1. a part the owning command would refuse — every rule below is that command's own zod rule or the kernel's
 *      `defineFlags` rule, quoted in the message;
 *   2. a duplicate primary key inside a part, which would make the sync's upsert order decide the result;
 *   3. an EMPTY part. `runReleasePreflight` in `modules/platform/src/flows/release.ts` treats a release with no
 *      steps bound as a failure rather than a pass, for the reason written there at length: a preflight that
 *      validates nothing and reports success is how a release with no catalogues reached production. A manifest
 *      with an empty catalogue is the same false green one phase earlier, so it fails the build instead.
 *
 * `now` is passed in rather than read, so the removeBy window is testable and a build of one SHA is reproducible.
 */
export function checkManifest(manifest: ReleaseManifest, now: Date): ManifestCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const bad = (message: string): void => void errors.push(message);

  if (!FULL_SHA.test(manifest.gitCommitSha)) {
    bad(`gitCommitSha must be 40 lower-case hex characters (content.SyncContentRelease.input.gitCommitSha): ${manifest.gitCommitSha}`);
  }
  if (manifest.release !== releaseOf(manifest.gitCommitSha)) {
    bad(`release must be the first 7 characters of gitCommitSha (33 §11.5): ${manifest.release}`);
  }
  if (manifest.release.length < 3 || manifest.release.length > 40) {
    bad(`release must be 3 to 40 characters (platform.SyncSchedules.input.release): ${manifest.release}`);
  }

  // --- schedules (platform.SyncSchedules.input.declarations) ---
  if (manifest.schedules.length === 0) bad('schedules is empty: a release that declares no schedule can fire no job (26 §5.1)');
  if (manifest.schedules.length > 500) bad(`schedules has ${manifest.schedules.length} rows; platform.SyncSchedules.input.declarations takes at most 500`);
  for (const dupe of duplicates(manifest.schedules.map((s) => s.jobName))) bad(`schedules names ${dupe} twice`);
  for (const s of manifest.schedules) {
    if (!JOB_NAME.test(s.jobName)) bad(`schedule jobName ${s.jobName} is not <schema>.<job_snake> (platform.SyncSchedules declaration)`);
    if (s.cron.length < 9 || s.cron.length > 120) bad(`schedule ${s.jobName} cron must be 9 to 120 characters (platform.SyncSchedules declaration): ${s.cron}`);
    if (!Number.isInteger(s.maxRuntimeSeconds) || s.maxRuntimeSeconds < 1 || s.maxRuntimeSeconds > 3600) {
      bad(`schedule ${s.jobName} maxRuntimeSeconds must be an integer 1..3600 (platform.SyncSchedules declaration): ${s.maxRuntimeSeconds}`);
    }
    if (!OWNER_MODULE.test(s.ownerModule)) bad(`schedule ${s.jobName} ownerModule is not a schema name (platform.SyncSchedules declaration): ${s.ownerModule}`);
    const prefix = s.jobName.split('.')[0];
    if (prefix !== undefined && prefix !== s.ownerModule) {
      bad(`schedule ${s.jobName} is owned by ${s.ownerModule}; the owner is the schema in the job name (job-dispatch.ts jobDeclarations)`);
    }
  }

  // --- flags (packages/kernel/src/flags.ts defineFlags, 33 §12.1) ---
  if (manifest.flags.length === 0) bad('flags is empty: the release carries no declared flag, so no kill switch could be reached (33 §12.1)');
  for (const dupe of duplicates(manifest.flags.map((f) => f.key))) bad(`flags names ${dupe} twice`);
  for (const f of manifest.flags) {
    if (!FLAG_KEY.test(f.key)) bad(`flag key ${f.key} is not <schema>.<feature_snake> (00 §6, kernel FLAG_KEY_PATTERN)`);
    const schema = f.key.split('.')[0];
    if (schema !== undefined && schema !== f.owner) bad(`flag ${f.key} must be owned by the schema in its key (kernel defineFlags)`);
    if (f.kind === 'kill_switch' && f.safeState === undefined) bad(`kill switch ${f.key} needs safeState (33 §12.1)`);
    if (f.kind === 'experiment' && NO_EXPERIMENT_OWNERS.has(f.owner)) bad(`no experiments on ${f.owner} (33 §12.1 rule 2): ${f.key}`);
    if (f.kind !== 'release') continue;
    if (f.removeBy === undefined) {
      bad(`release flag ${f.key} needs removeBy (33 §12.1)`);
      continue;
    }
    if (!CIVIL_DATE.test(f.removeBy)) {
      bad(`release flag ${f.key} removeBy must be YYYY-MM-DD (33 §12.1): ${f.removeBy}`);
      continue;
    }
    const due = Date.parse(`${f.removeBy}T00:00:00Z`);
    const daysLeft = Math.floor((due - now.getTime()) / DAY_MS);
    // 33 §12.1: "CI warns 14 days before and fails after".
    if (daysLeft < 0) bad(`release flag ${f.key} is past its removeBy ${f.removeBy} (33 §12.1)`);
    else if (daysLeft <= REMOVE_BY_WARNING_DAYS) warnings.push(`release flag ${f.key} must be removed by ${f.removeBy} (${daysLeft} days left, 33 §12.1)`);
  }

  // --- brief types (15) ---
  if (manifest.briefTypes.length === 0) bad('briefTypes is empty: work.SyncBriefTypeRegistry would register no plugin version (15 §2.3)');
  for (const dupe of duplicates(manifest.briefTypes.map((b) => `${b.code}@${b.version}`))) {
    bad(`briefTypes names ${dupe} twice; work.SyncBriefTypeRegistry keys a plugin version by code@version`);
  }

  // --- notification types (22) ---
  if (manifest.notificationTypes.length === 0) bad('notificationTypes is empty: comms.SyncCatalogue would install no template, so no notification could be rendered (22 §2.2)');
  for (const dupe of duplicates(manifest.notificationTypes.map((n) => n.key))) bad(`notificationTypes names ${dupe} twice`);
  for (const n of manifest.notificationTypes) {
    const outside = n.defaultChannels.filter((c) => !n.allowedChannels.includes(c));
    if (outside.length > 0) bad(`notification type ${n.key} defaults to channels it does not allow: ${outside.join(', ')}`);
  }

  // --- contact routes (24) ---
  if (manifest.contactRoutes.length === 0) bad('contactRoutes is empty: support.SyncContactRoutes would install no route, so E-53 and A-31 would render label keys naming no entry (24 §7)');
  for (const dupe of duplicates(manifest.contactRoutes.map((r) => r.key))) bad(`contactRoutes names ${dupe} twice`);

  // --- unbound catalogues ---
  for (const u of manifest.unbound) {
    if (u.catalogue === '' || u.command === '' || u.reason === '') {
      bad(`an unbound catalogue must name the catalogue, its command and the reason (platform-runtime.ts UnboundCatalogue): ${JSON.stringify(u)}`);
    }
  }

  return { errors, warnings };
}

/** Field order is fixed so two builds of one SHA write byte-identical files. */
export function buildManifest(input: {
  readonly gitCommitSha: string;
  readonly schedules: readonly ManifestSchedule[];
  readonly flags: readonly ManifestFlag[];
  readonly briefTypes: readonly ManifestBriefType[];
  readonly notificationTypes: readonly ManifestNotificationType[];
  readonly contactRoutes: readonly ManifestContactRoute[];
  readonly unbound: readonly UnboundCatalogue[];
}): ReleaseManifest {
  return {
    release: releaseOf(input.gitCommitSha),
    gitCommitSha: input.gitCommitSha,
    schedules: [...input.schedules].sort((a, b) => a.jobName.localeCompare(b.jobName)),
    flags: [...input.flags].sort((a, b) => a.key.localeCompare(b.key)),
    briefTypes: [...input.briefTypes].sort((a, b) => `${a.code}@${a.version}`.localeCompare(`${b.code}@${b.version}`)),
    notificationTypes: [...input.notificationTypes].sort((a, b) => a.key.localeCompare(b.key)),
    contactRoutes: [...input.contactRoutes].sort((a, b) => a.key.localeCompare(b.key)),
    unbound: [...input.unbound].sort((a, b) => a.catalogue.localeCompare(b.catalogue)),
  };
}
