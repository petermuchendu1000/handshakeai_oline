/**
 * Writes `release-manifest.json` at the repository root (36 §3 "Release manifest file", script `release:manifest`).
 * `main.yml`'s build job runs it; `main.yml` and `deploy-production.yml` then post the file with
 * `node tooling/ops/src/job-call.ts --body-file release-manifest.json` to `platform.release_preflight` and
 * `platform.release_sync`.
 *
 *   pnpm --filter @pantheons/release manifest --commit-sha <40 hex> [--out release-manifest.json]
 *
 * The commit SHA comes from `--commit-sha` or `$GITHUB_SHA`; no git command is run, so the manifest describes the
 * commit CI says it is building and nothing else. Exit 0 when the manifest is written, 1 when it is internally
 * inconsistent (33 §11.3 "Build fails on an internally inconsistent manifest"), 2 on a usage error.
 *
 * On top of `checkManifest`, each part is parsed by the zod schema of the command that owns it — the only real
 * check that the sync would accept it. `platform.SyncSchedules.input` needs an `environment`, which the manifest
 * deliberately does not carry (one artefact is promoted to both staging and production), so `production` is used
 * for the validation alone: it is the strictest value, because it is the one that keeps every declaration.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SyncSchedules } from '@pantheons/platform';
import { SyncBriefTypeRegistry } from '@pantheons/work';
import {
  collectBriefTypes,
  collectContactRoutes,
  collectFlags,
  collectNotificationTypes,
  collectSchedules,
  unboundCatalogues,
} from './collect.ts';
import { buildManifest, checkManifest } from './manifest.ts';

function fail(message: string): never {
  process.stderr.write(`release:manifest: ${message}\n`);
  process.exit(2);
}

/**
 * 36 §3: the file goes "at the repository root". The default is anchored to this file (`tooling/release/src`)
 * rather than to `process.cwd()`, because `pnpm --filter @pantheons/release` runs with the package as the working
 * directory, which would put the manifest where neither workflow looks for it. An explicit `--out` is relative to
 * the working directory, as a path given on a command line should be.
 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'commit-sha': { type: 'string' },
      out: { type: 'string' },
    },
    strict: true,
  });

  const gitCommitSha = values['commit-sha'] ?? process.env['GITHUB_SHA'] ?? fail('--commit-sha or GITHUB_SHA is required');
  const manifest = buildManifest({
    gitCommitSha,
    schedules: collectSchedules(),
    flags: collectFlags(),
    briefTypes: collectBriefTypes(),
    notificationTypes: collectNotificationTypes(),
    contactRoutes: collectContactRoutes(),
    unbound: unboundCatalogues(),
  });

  const { errors, warnings } = checkManifest(manifest, new Date());
  const problems = [...errors];

  // The owning commands' own schemas, which is what "the sync would accept this" means.
  const schedules = SyncSchedules.input.safeParse({
    release: manifest.release,
    environment: 'production',
    declarations: manifest.schedules,
    dryRun: true,
  });
  if (!schedules.success) {
    for (const issue of schedules.error.issues) problems.push(`platform.SyncSchedules rejects schedules${issue.path.length > 0 ? ` at ${issue.path.join('.')}` : ''}: ${issue.message}`);
  }
  const briefTypes = SyncBriefTypeRegistry.input.safeParse({ release: manifest.release, dryRun: true });
  if (!briefTypes.success) {
    for (const issue of briefTypes.error.issues) problems.push(`work.SyncBriefTypeRegistry rejects the release id: ${issue.message}`);
  }

  for (const warning of warnings) process.stderr.write(`release:manifest: warning: ${warning}\n`);
  if (problems.length > 0) {
    for (const problem of problems) process.stderr.write(`release:manifest: ${problem}\n`);
    process.stderr.write(`release:manifest: the manifest is internally inconsistent (33 §11.3); nothing written\n`);
    process.exit(1);
  }

  const out = values.out === undefined ? resolve(REPO_ROOT, 'release-manifest.json') : resolve(values.out);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(manifest, null, 2)}\n`);
  process.stderr.write(
    `release:manifest: ${out} release=${manifest.release} schedules=${manifest.schedules.length} flags=${manifest.flags.length} ` +
      `briefTypes=${manifest.briefTypes.length} notificationTypes=${manifest.notificationTypes.length} ` +
      `contactRoutes=${manifest.contactRoutes.length} unbound=${manifest.unbound.length}\n`,
  );
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? (error.stack ?? error.message) : String(error));
});
