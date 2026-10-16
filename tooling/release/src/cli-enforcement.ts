/**
 * Writes `.enforcement/results.json` (36 §3 "Enforcement results file", 33 §7.2 "Reporting to A-27").
 * `main.yml`'s `report` job then posts it with
 * `node tooling/ops/src/job-call.ts --job ops.record_enforcement_tests --body-file .enforcement/results.json`.
 *
 *   pnpm --filter @pantheons/release enforcement --commit-sha <40 hex> \
 *     [--vitest vitest-results.json] [--tap pgtap.tap] [--playwright playwright-results.json] \
 *     [--known registered.json] \
 *     [--run-url https://github.com/...] [--environment ci|staging] [--out .enforcement/results.json]
 *
 * `--known` is the response of `ops.list_enforcement_tests`, and in CI it is not optional in practice: the
 * recording command fails the WHOLE batch on one unregistered name, so without the filter a single ordinary unit
 * test whose title starts with a `<schema>.<word>` token records zero coverage for the run (see
 * `splitByRegistered` in `enforcement.ts`). The flag is still a flag rather than a fetch, because this generator
 * makes no network call; `main.yml`'s `report` job gets the list with the same `job-call.ts` it posts with.
 *
 * Every source file is optional and a missing one contributes nothing — the three suites run in different jobs and
 * on different triggers (33 §7.1 L1–L7). The file is validated against `ops.RecordEnforcementTests.input`, the
 * schema of the command that ingests it, before it is written.
 *
 * It is written even when it holds no rows, and the reason is the step it feeds: `main.yml` currently prints
 * "no enforcement results were produced by this build" and exits 0 when the file is absent, so an absent file is
 * indistinguishable from a build whose control tests all passed. An empty `results` array posted to
 * `ops.RecordEnforcementTests` records every registered control as `error` (its handler fills `missing`), which is
 * 33 §7.2's rule — "a registered name that did not run is posted as `error`, never omitted".
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { commands as opsCommands } from '@pantheons/ops';
import { buildResultsFile, checkResultsFile, splitByRegistered } from './enforcement.ts';

/**
 * The schema the file is posted into. `ops.RecordEnforcementTests` is not re-exported by name from
 * `@pantheons/ops` (its registry exports only the `commands` array and the few commands the ops pages dispatch),
 * so it is looked up in that array — which is the same object the composition root registers.
 */
const RECORD_ENFORCEMENT_TESTS = 'ops.RecordEnforcementTests';

/** `main.yml`'s `report` job reads `.enforcement/results.json` from the repository root (see cli-manifest.ts). */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function fail(message: string): never {
  process.stderr.write(`release:enforcement: ${message}\n`);
  process.exit(2);
}

async function readJson(path: string | undefined): Promise<unknown> {
  if (path === undefined) return undefined;
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

async function readText(path: string | undefined): Promise<string | undefined> {
  if (path === undefined) return undefined;
  return readFile(path, 'utf8');
}

/**
 * The registered control names out of `--known`, in any of the three shapes that call can arrive in: the command
 * output itself (`{testNames}`), the jobs route's envelope around it (`{output: {testNames}}`, which is what
 * `tooling/ops/src/job-call.ts` prints), or a bare array someone pasted.
 */
function knownNames(parsed: unknown, path: string): string[] {
  const envelope = parsed as { testNames?: unknown; output?: { testNames?: unknown } } | null;
  const raw = Array.isArray(parsed) ? parsed : (envelope?.testNames ?? envelope?.output?.testNames);
  if (!Array.isArray(raw) || raw.some((n) => typeof n !== 'string')) {
    fail(`--known ${path} must be a string array, {testNames: […]} or {output: {testNames: […]}} (ops.ListEnforcementTests.output)`);
  }
  return raw as string[];
}

/** The run URL GitHub Actions can always build from its own variables; `--run-url` overrides it. */
function runUrlFromEnv(): string | undefined {
  const server = process.env['GITHUB_SERVER_URL'];
  const repository = process.env['GITHUB_REPOSITORY'];
  const runId = process.env['GITHUB_RUN_ID'];
  if (!server || !repository || !runId) return undefined;
  return `${server}/${repository}/actions/runs/${runId}`;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'commit-sha': { type: 'string' },
      vitest: { type: 'string' },
      tap: { type: 'string' },
      playwright: { type: 'string' },
      known: { type: 'string' },
      'run-url': { type: 'string' },
      'run-at': { type: 'string' },
      environment: { type: 'string', default: 'ci' },
      out: { type: 'string' },
    },
    strict: true,
  });

  const commitSha = values['commit-sha'] ?? process.env['GITHUB_SHA'] ?? fail('--commit-sha or GITHUB_SHA is required');
  const environment = values.environment;
  if (environment !== 'ci' && environment !== 'staging') fail('--environment must be ci or staging (ops.RecordEnforcementTests.input.environment)');
  const ciRunUrl = values['run-url'] ?? runUrlFromEnv();

  const vitest = await readJson(values.vitest);
  const tap = await readText(values.tap);
  const playwright = await readJson(values.playwright);
  const merged = buildResultsFile({
    commitSha,
    runAt: values['run-at'] ?? new Date().toISOString(),
    environment,
    ...(ciRunUrl === undefined ? {} : { ciRunUrl }),
    ...(vitest === undefined ? {} : { vitest }),
    ...(tap === undefined ? {} : { tap }),
    ...(playwright === undefined ? {} : { playwright }),
  });

  // Without the registered set this cannot tell a control from any other test whose title starts with an ID-shaped
  // token, and one such row fails the whole post. Saying so is the only honest thing the generator can do alone.
  let file = merged;
  if (values.known === undefined) {
    process.stderr.write(
      'release:enforcement: no --known list; every ID-shaped test title is reported, and one unregistered name makes ' +
        'ops.RecordEnforcementTests reject the whole batch (OPS.UNKNOWN_TEST_NAME). Pass the output of ' +
        'ops.list_enforcement_tests as --known.\n',
    );
  } else {
    const known = knownNames(await readJson(values.known), values.known);
    const split = splitByRegistered(merged.results, known);
    file = { ...merged, results: split.kept };
    if (split.unregistered.length > 0) {
      process.stderr.write(
        `release:enforcement: dropped ${split.unregistered.length} name(s) no active control is registered under: ${split.unregistered.slice(0, 20).join(', ')}\n`,
      );
    }
  }

  const problems = checkResultsFile(file);
  const command = opsCommands.find((c) => c.name === RECORD_ENFORCEMENT_TESTS);
  if (command === undefined) fail(`${RECORD_ENFORCEMENT_TESTS} is not registered in @pantheons/ops commands`);
  const parsed = command.input.safeParse(file);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) problems.push(`${RECORD_ENFORCEMENT_TESTS} rejects the file${issue.path.length > 0 ? ` at ${issue.path.join('.')}` : ''}: ${issue.message}`);
  }
  if (problems.length > 0) {
    for (const problem of problems) process.stderr.write(`release:enforcement: ${problem}\n`);
    process.exit(1);
  }

  const out = values.out === undefined ? resolve(REPO_ROOT, '.enforcement', 'results.json') : resolve(values.out);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(file, null, 2)}\n`);
  const counts = file.results.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.outcome]: (acc[r.outcome] ?? 0) + 1 }), {});
  process.stderr.write(`release:enforcement: ${out} ${file.results.length} test ids ${JSON.stringify(counts)}\n`);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? (error.stack ?? error.message) : String(error));
});
