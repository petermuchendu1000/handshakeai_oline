/**
 * Merges the per-package Vitest JSON reports into the ONE `--vitest` file `cli-enforcement.ts` takes
 * (33 §7.2 "Reporting to A-27").
 *
 *   pnpm release:vitest [--root <dir>] [--out .enforcement/vitest.json] [--allow-empty] [--require-ids]
 *
 * WHY A MERGE AND NOT ONE REPORTER RUN PER FILE. `pnpm turbo run lint typecheck test:unit test:prop test:contract`
 * fans out across about twenty packages and `pnpm turbo run test:int` across fourteen more, each running its own
 * Vitest, so a build leaves dozens of reports (`<package>/.enforcement/vitest-<task>.json`, written by the shared
 * preset in `packages/tooling/vitest-config/index.js`). `mergeResults` is per-ID and idempotent, so calling the
 * reporter once per file into separate outputs and merging those would give the same rows — but it would also
 * repeat the `--known` filter, the `ops.RecordEnforcementTests` validation and the "no rows" decision dozens of
 * times, and the merge of the OUTPUTS would have to re-implement `mergeOutcome` outside the package that owns it.
 * Merging the INPUTS instead needs no new semantics at all: `parseVitest` reads nothing but
 * `testResults[].assertionResults[]`, so concatenating those arrays is exactly the report a single run would have
 * produced, and the reporter still runs once, filters once and validates once.
 *
 * It fails rather than writing an empty report when it finds no file, and (with `--require-ids`) when the files it
 * found carry no test ID at all. Both are the same asymmetry 33 §7.2 cares about: a build that produced no
 * evidence must not be indistinguishable from a build whose controls all passed.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { testIdOf } from './enforcement.ts';

/** The directory each suite writes into, relative to its package root; mirrors `ENFORCEMENT_DIR` in the preset. */
const ENFORCEMENT_DIR = '.enforcement';

/** `vitest-<task>.json`, one per package per test task. The merged output is `vitest.json`, so it never matches. */
const REPORT_FILE = /^vitest-[A-Za-z0-9-]+\.json$/;

/** Directories that cannot hold a package's own results and are expensive to walk. */
const SKIP_DIRS = new Set(['node_modules', '.git', '.turbo', '.next', '.open-next', 'dist', 'coverage', '.wrangler']);

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function fail(message: string): never {
  process.stderr.write(`release:vitest: ${message}\n`);
  process.exit(2);
}

interface VitestAssertion {
  readonly ancestorTitles?: readonly string[];
  readonly title?: string;
  readonly fullName?: string;
  readonly status?: string;
}
interface VitestFile {
  readonly assertionResults?: readonly VitestAssertion[];
}

async function findReports(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === ENFORCEMENT_DIR) {
        for (const file of await readdir(join(dir, entry.name), { withFileTypes: true })) {
          if (file.isFile() && REPORT_FILE.test(file.name)) found.push(join(dir, entry.name, file.name));
        }
        continue;
      }
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(join(dir, entry.name));
    }
  };
  await walk(root);
  return found.sort();
}

/** One assertion carries an ID when `testIdOf` reads one off its own title, a `describe` title or its full name. */
function carriesId(assertion: VitestAssertion): boolean {
  const titles = [...(assertion.ancestorTitles ?? []), assertion.title ?? '', assertion.fullName ?? ''];
  return titles.some((title) => testIdOf(title) !== null);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      root: { type: 'string' },
      out: { type: 'string' },
      'allow-empty': { type: 'boolean', default: false },
      'require-ids': { type: 'boolean', default: false },
    },
    strict: true,
  });

  const root = values.root === undefined ? REPO_ROOT : resolve(values.root);
  const out = values.out === undefined ? resolve(REPO_ROOT, ENFORCEMENT_DIR, 'vitest.json') : resolve(values.out);

  const reports = await findReports(root);
  const testResults: VitestFile[] = [];
  let assertions = 0;
  let withId = 0;
  for (const report of reports) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(report, 'utf8')) as unknown;
    } catch (error) {
      fail(`${relative(root, report)} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    const files = (parsed as { testResults?: readonly VitestFile[] } | null)?.testResults;
    if (!Array.isArray(files)) fail(`${relative(root, report)} has no testResults array; it is not a Vitest JSON report`);
    for (const file of files) {
      testResults.push(file);
      for (const assertion of file.assertionResults ?? []) {
        assertions += 1;
        if (carriesId(assertion)) withId += 1;
      }
    }
    process.stderr.write(`release:vitest:   ${relative(root, report)}\n`);
  }

  if (reports.length === 0 && !values['allow-empty']) {
    fail(
      `no ${ENFORCEMENT_DIR}/vitest-*.json under ${root}. The suites did not run, or they ran without the shared ` +
        'reporter (packages/tooling/vitest-config/index.js). Refusing to write an empty report, because no evidence ' +
        'must not look like a build whose controls all passed (33 §7.2).',
    );
  }
  if (values['require-ids'] && withId === 0) {
    fail(
      `${reports.length} report(s) and ${assertions} assertion(s), none of which carries a test ID (33 §7.2 ` +
        '"Carrying the ID"). Refusing to write a report that would record every registered control as never run.',
    );
  }

  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify({ testResults }, null, 2)}\n`);
  process.stderr.write(
    `release:vitest: ${out} ${reports.length} report(s), ${testResults.length} file(s), ${assertions} assertion(s), ${withId} carrying a test id\n`,
  );
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? (error.stack ?? error.message) : String(error));
});
