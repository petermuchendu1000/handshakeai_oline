/**
 * `pnpm test:ids` — the test-ID registry check of 33 §7.2, and the `test-ids.json` artefact it names.
 *
 *   pnpm test:ids [--out .enforcement/test-ids.json] [--tap .enforcement/pgtap.tap]
 *                 [--vitest <file>] [--playwright <file>] [--json] [--quiet] [--max-list <n>]
 *
 * WHAT IT READS (33 §7.2 "Collection"), and it says so for each source on every run:
 *   documents  the ID columns of every module document (`docs/architecture/1*.md`, `2*.md`), the test tables of
 *              `30`, `32` §12.3, and 33's own catalogue (§6.4, §6.5) and drill (§10.3) tables
 *   vitest     `vitest list --json` in every workspace package that declares a `test:*` script running Vitest,
 *              once per distinct (config, environment) pair those scripts use
 *   pgtap      the assertion descriptions in `supabase/tests/database/**` (see `sqlStringLiterals` for why the
 *              files and not a run, and what that cannot see); `--tap` cross-checks them against a real run
 *   playwright `playwright test --list --reporter=json` in `apps/e2e`
 *
 * AN UNCOLLECTED SOURCE IS AN ERROR, NOT A ZERO. Reading an empty source as "nothing missing" is the same defect
 * as the one this script was written to remove, one level up: the step was named for a check that did not exist,
 * and `--if-present` made its absence look like success. So every source's state is printed, and a source that
 * could not be collected fails the gate with the reason, rather than quietly contributing no IDs.
 *
 * EXIT STATUS: 0 when there is no error (warnings do not fail — 33 §7.2 is explicit that documentation drift is a
 * warning), 1 when there is at least one error, 2 when the tool itself could not run.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { ModuleManifest } from '@pantheons/kernel';
import {
  MODULE_SCHEMAS,
  assertOwnersMatchRegex,
  buildRegistry,
  documentFiles,
  markdownTables,
  owedNotes,
  scanDocument,
  scanPgTapTap,
  scanPlaywrightList,
  scanVitestList,
  sqlFiles,
  type CodeScan,
  type CodeTest,
  type DocumentedId,
  type ExaminedTitle,
  type Finding,
  type MalformedCodeId,
  type PhantomVitestEntry,
  type SourceState,
  type TemplatedId,
} from './test-ids.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ARCH_DIR = join(REPO_ROOT, 'docs', 'architecture');
const PGTAP_DIR = join(REPO_ROOT, 'supabase', 'tests', 'database');
const E2E_DIR = join(REPO_ROOT, 'apps', 'e2e');

/** `.enforcement/` is already gitignored and already holds the other two A-27 evidence files (33 §7.2). */
const DEFAULT_OUT = join(REPO_ROOT, '.enforcement', 'test-ids.json');

/** Directories that hold no workspace package and are expensive to walk; mirrors `cli-collect.ts`'s list. */
const SKIP_DIRS = new Set(['node_modules', '.git', '.turbo', '.next', '.open-next', 'dist', 'coverage', '.wrangler', '.enforcement']);

/** `vitest list` on ~45 (package, config) pairs; four at a time keeps the wall clock near the slowest one. */
const LIST_CONCURRENCY = 4;

function fail(message: string): never {
  process.stderr.write(`test:ids: ${message}\n`);
  process.exit(2);
}

/**
 * A path argument, resolved against the REPOSITORY ROOT rather than the working directory.
 *
 * `pnpm test:ids` is `pnpm --filter @pantheons/release test-ids`, and pnpm runs a filtered script with the
 * PACKAGE as its working directory. So `pnpm run test:ids --tap .enforcement/pgtap.tap` — which is what both
 * workflows pass, pointing at the file `pnpm test:db:tap` wrote at the root — looked for
 * `tooling/release/.enforcement/pgtap.tap` and exited 2. Every path this CLI takes is written by someone standing
 * at the root, so that is what a relative one means here. An absolute path is untouched.
 */
function fromRoot(path: string): string {
  return isAbsolute(path) ? path : resolve(REPO_ROOT, path);
}

function log(message: string): void {
  process.stderr.write(`test:ids: ${message}\n`);
}

// ---- Module manifests ------------------------------------------------------------------------------------------

/**
 * `manifest.status` per module schema. The manifest module is imported DIRECTLY
 * (`modules/<schema>/src/manifest.ts`) rather than through the package index, exactly as
 * `tooling/arch/src/check.ts` does it: the index is `server-only` and pulls the whole module graph, and all this
 * needs is one generated object.
 */
async function loadManifests(): Promise<ModuleManifest[]> {
  const out: ModuleManifest[] = [];
  for (const m of MODULE_SCHEMAS) {
    const url = pathToFileURL(join(REPO_ROOT, `modules/${m.schema}/src/manifest.ts`)).href;
    const mod = (await import(url)) as { manifest?: ModuleManifest };
    if (mod.manifest === undefined) fail(`modules/${m.schema}/src/manifest.ts exports no \`manifest\``);
    out.push(mod.manifest);
  }
  return out;
}

// ---- Vitest listing --------------------------------------------------------------------------------------------

interface ListInvocation {
  /** Package directory, absolute. */
  readonly cwd: string;
  /** Repo-relative, for the log. */
  readonly label: string;
  /** `--config <file>`, or none. */
  readonly config: string | null;
  /** Environment variables the package's own script sets (e.g. `PANTHEONS_TEST_SET=journeys`). */
  readonly env: Readonly<Record<string, string>>;
}

/** `NAME=value NAME2=value2 rest…` → the leading assignments and the rest of the command. */
function splitEnvPrefix(command: string): { env: Record<string, string>; rest: string } {
  const env: Record<string, string> = {};
  let rest = command.trim();
  for (;;) {
    const match = /^([A-Z_][A-Z0-9_]*)=(\S*)\s+/.exec(rest);
    if (match === null) break;
    env[match[1] ?? ''] = match[2] ?? '';
    rest = rest.slice(match[0].length);
  }
  return { env, rest };
}

/**
 * The distinct Vitest listings one package needs, derived from its own `test:*` scripts.
 *
 * WHY FROM THE SCRIPTS AND NOT FROM A GLOB OF `vitest*.config.*`. The configs are not interchangeable: the
 * integration config is selected with `--config vitest.int.config.js`, and `apps/web` selects its journey set
 * with `PANTHEONS_TEST_SET=journeys` against the SAME config file. Reading the scripts gets both, and gets them
 * from the one place that is also what CI runs. Positional path filters (`vitest run test/property`) and
 * reporter flags are dropped: `--config` plus the environment is what changes WHICH tests exist, and the default
 * config's `include` already covers `test/property` and `test/contract`.
 */
function listInvocationsOf(packageDir: string, scripts: Readonly<Record<string, string>>): ListInvocation[] {
  const seen = new Map<string, ListInvocation>();
  for (const [name, command] of Object.entries(scripts)) {
    if (!name.startsWith('test')) continue;
    const { env, rest } = splitEnvPrefix(command);
    // `pantheons-db-lock vitest run …` — the lock serialises real database runs; listing touches no database.
    const stripped = rest.replace(/^pantheons-db-lock\s+/, '');
    if (!/^vitest\s/.test(stripped)) continue;
    const config = /--config\s+(\S+)/.exec(stripped)?.[1] ?? null;
    const key = `${config ?? ''}\u0000${Object.entries(env).sort().map(([k, v]) => `${k}=${v}`).join(' ')}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      cwd: packageDir,
      label: `${relative(REPO_ROOT, packageDir)}${config === null ? '' : ` (${config})`}${Object.keys(env).length === 0 ? '' : ` [${Object.keys(env).join(',')}]`}`,
      config,
      env,
    });
  }
  return [...seen.values()];
}

/** Every workspace package directory holding a `package.json`, found by walking the tree once. */
async function packageDirs(root: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true });
    if (dir !== root && entries.some((e) => e.isFile() && e.name === 'package.json')) out.push(dir);
    for (const entry of entries) {
      if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue;
      await walk(join(dir, entry.name));
    }
  };
  await walk(root);
  return out.sort();
}

interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function run(command: string, args: readonly string[], cwd: string, env: Readonly<Record<string, string>>): Promise<RunResult> {
  return new Promise((resolveRun) => {
    const child = spawn(command, [...args], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      resolveRun({ code: null, stdout, stderr: `${stderr}${error.message}` });
    });
    child.on('close', (code) => {
      resolveRun({ code, stdout, stderr });
    });
  });
}

/** `vitest list --json` prints the array to stdout; a package with no test file prints `[]`. */
function parseListJson(stdout: string, label: string): unknown[] {
  const start = stdout.indexOf('[');
  const end = stdout.lastIndexOf(']');
  if (start === -1 || end < start) fail(`vitest list --json in ${label} printed no JSON array:\n${stdout.slice(0, 2000)}`);
  const parsed = JSON.parse(stdout.slice(start, end + 1)) as unknown;
  if (!Array.isArray(parsed)) fail(`vitest list --json in ${label} did not print an array`);
  return parsed;
}

/** A cached synchronous reader for `scanVitestList`'s location check; the same test file holds many entries. */
function sourceReader(): (absolutePath: string) => string | null {
  const cache = new Map<string, string | null>();
  return (absolutePath) => {
    const hit = cache.get(absolutePath);
    if (hit !== undefined) return hit;
    let text: string | null;
    try {
      text = readFileSync(absolutePath, 'utf8');
    } catch {
      text = null;
    }
    cache.set(absolutePath, text);
    return text;
  };
}

async function collectVitest(): Promise<{ scan: CodeScan; state: SourceState; phantoms: readonly PhantomVitestEntry[] }> {
  const invocations: ListInvocation[] = [];
  for (const dir of await packageDirs(REPO_ROOT)) {
    const parsed = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    invocations.push(...listInvocationsOf(dir, parsed.scripts ?? {}));
  }
  if (invocations.length === 0) {
    return {
      scan: { tests: [], malformed: [], examined: [] },
      state: { name: 'vitest', collected: false, detail: 'no workspace package declares a `test:*` script that runs Vitest', idCount: 0, titleCount: 0 },
      phantoms: [],
    };
  }

  const read = sourceReader();
  const tests: CodeTest[] = [];
  const malformed: MalformedCodeId[] = [];
  const examined: ExaminedTitle[] = [];
  const phantoms: PhantomVitestEntry[] = [];
  const failures: string[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      const invocation = invocations[index];
      if (invocation === undefined) return;
      const args = ['exec', 'vitest', 'list', '--json', ...(invocation.config === null ? [] : ['--config', invocation.config])];
      const result = await run('pnpm', args, invocation.cwd, invocation.env);
      if (result.code !== 0) {
        failures.push(`${invocation.label} exited ${String(result.code)}: ${result.stderr.trim().split('\n').slice(-3).join(' | ')}`);
        continue;
      }
      const scan = scanVitestList(parseListJson(result.stdout, invocation.label), REPO_ROOT, read);
      tests.push(...scan.tests);
      malformed.push(...scan.malformed);
      examined.push(...scan.examined);
      phantoms.push(...scan.phantoms);
    }
  };
  await Promise.all(Array.from({ length: Math.min(LIST_CONCURRENCY, invocations.length) }, worker));

  const ids = new Set(tests.map((t) => t.id)).size;
  if (failures.length > 0) {
    return {
      scan: { tests, malformed, examined },
      state: {
        name: 'vitest',
        collected: false,
        detail: `${failures.length} of ${invocations.length} \`vitest list --json\` invocation(s) failed, so the collected set is incomplete — ${failures.join('; ')}`,
        idCount: ids,
        titleCount: examined.length,
      },
      phantoms,
    };
  }
  return {
    scan: { tests, malformed, examined },
    state: {
      name: 'vitest',
      collected: true,
      detail: `vitest list --json in ${invocations.length} (package, config) pair(s); ${phantoms.length} listed entr(y/ies) rejected as not a test call`,
      idCount: ids,
      titleCount: examined.length,
    },
    phantoms,
  };
}

// ---- Playwright listing ----------------------------------------------------------------------------------------

async function collectPlaywright(fromFile: string | undefined): Promise<{ scan: CodeScan; state: SourceState }> {
  const empty: CodeScan = { tests: [], malformed: [], examined: [] };
  let report: unknown;
  let how: string;
  if (fromFile !== undefined) {
    report = JSON.parse(await readFile(fromRoot(fromFile), 'utf8')) as unknown;
    how = `--playwright ${relative(REPO_ROOT, fromRoot(fromFile))}`;
  } else {
    if (!existsSync(join(E2E_DIR, 'package.json'))) {
      return {
        scan: empty,
        state: { name: 'playwright', collected: false, detail: 'apps/e2e/package.json does not exist, so the e2e.* controls of 33 §7.9 have no source', idCount: 0, titleCount: 0 },
      };
    }
    const result = await run('pnpm', ['exec', 'playwright', 'test', '--list', '--reporter=json'], E2E_DIR, {});
    if (result.code !== 0) {
      return {
        scan: empty,
        state: {
          name: 'playwright',
          collected: false,
          detail: `\`playwright test --list\` in apps/e2e exited ${String(result.code)}: ${result.stderr.trim().split('\n').slice(-3).join(' | ')}`,
          idCount: 0,
          titleCount: 0,
        },
      };
    }
    const start = result.stdout.indexOf('{');
    if (start === -1) {
      return {
        scan: empty,
        state: { name: 'playwright', collected: false, detail: '`playwright test --list --reporter=json` printed no JSON object', idCount: 0, titleCount: 0 },
      };
    }
    report = JSON.parse(result.stdout.slice(start)) as unknown;
    how = 'playwright test --list --reporter=json in apps/e2e';
  }
  const scan = scanPlaywrightList(report, REPO_ROOT, `${relative(REPO_ROOT, E2E_DIR)}/tests`);
  if (scan.examined.length === 0) {
    return { scan, state: { name: 'playwright', collected: false, detail: `${how} listed no test at all`, idCount: 0, titleCount: 0 } };
  }
  return {
    scan,
    state: { name: 'playwright', collected: true, detail: how, idCount: new Set(scan.tests.map((t) => t.id)).size, titleCount: scan.examined.length },
  };
}

// ---- pgTAP -----------------------------------------------------------------------------------------------------

/**
 * The pgTAP source is a RAW TAP capture (`pnpm test:db:tap`), because reading the `.sql` files cannot do it:
 * `scanPgTapTap`'s header records the measurement (689 IDs missed, ~419 invented, five false OBS-C2 errors).
 * The default path is the one `pgtap-tap.sh` and both workflows already write.
 */
const DEFAULT_TAP = join(REPO_ROOT, '.enforcement', 'pgtap.tap');

function collectPgTap(tapFile: string | undefined): { scan: CodeScan; state: SourceState } {
  const empty: CodeScan = { tests: [], malformed: [], examined: [] };
  const sqlCount = existsSync(PGTAP_DIR) ? sqlFiles(PGTAP_DIR).length : 0;
  const path = tapFile === undefined ? (existsSync(DEFAULT_TAP) ? DEFAULT_TAP : undefined) : fromRoot(tapFile);
  if (path === undefined) {
    return {
      scan: empty,
      state: {
        name: 'pgtap',
        collected: false,
        detail:
          `no TAP capture (looked for ${relative(REPO_ROOT, DEFAULT_TAP)}; --tap <file> overrides it) while `
          + `${sqlCount} pgTAP file(s) exist under ${relative(REPO_ROOT, PGTAP_DIR)}. `
          + 'Run `pnpm test:db:tap` against a database with the migrations applied. The `.sql` files are NOT read '
          + 'as a substitute: measured over this repository that misses 689 run-time-generated descriptions and '
          + 'invents about 419 from table names, flag keys and event types (see `scanPgTapTap`).',
        idCount: 0,
        titleCount: 0,
      },
    };
  }
  const scan = scanPgTapTap(readFileSync(path, 'utf8'));
  const detail = `${relative(REPO_ROOT, path)} (${sqlCount} .sql file(s) in the tree)`;
  if (scan.examined.length === 0) {
    return { scan, state: { name: 'pgtap', collected: false, detail: `${detail} holds no TAP assertion line at all; the suite asserted nothing, which is not a pass`, idCount: 0, titleCount: 0 } };
  }
  return { scan, state: { name: 'pgtap', collected: true, detail, idCount: new Set(scan.tests.map((t) => t.id)).size, titleCount: scan.examined.length } };
}

// ---- Documents -------------------------------------------------------------------------------------------------

/**
 * Command names in both spellings a document might use: `pay.AccrueWorkTime` as the manifest writes it, and the
 * bare `AccrueWorkTime` the §10.1 "Enforced by" column usually writes. Only used to MEASURE the undecided second
 * reading of §7.2's first error clause (see `owedNotes`); it enforces nothing.
 */
function manifestCommandNames(manifests: readonly ModuleManifest[]): Set<string> {
  const out = new Set<string>();
  for (const manifest of manifests) {
    for (const command of manifest.commands) {
      out.add(command.name);
      const short = command.name.split('.')[1];
      if (short !== undefined) out.add(short);
    }
  }
  return out;
}

function collectDocuments(manifests: readonly ModuleManifest[]): {
  documented: DocumentedId[];
  templated: TemplatedId[];
  state: SourceState;
  tablesRead: number;
  otherTokens: number;
} {
  const commands = manifestCommandNames(manifests);
  const documented: DocumentedId[] = [];
  const templated: TemplatedId[] = [];
  let tablesRead = 0;
  let otherTokens = 0;
  const files = documentFiles(ARCH_DIR);
  for (const absolute of files) {
    const doc = relative(REPO_ROOT, absolute);
    const scan = scanDocument(doc, readFileSync(absolute, 'utf8'), commands);
    documented.push(...scan.ids);
    templated.push(...scan.templated);
    tablesRead += scan.tablesRead;
    otherTokens += scan.otherTokens;
  }
  const ids = new Set(documented.map((d) => d.id)).size;
  if (files.length === 0 || ids === 0) {
    return {
      documented,
      templated,
      state: { name: 'documents', collected: false, detail: `${files.length} document(s) under ${relative(REPO_ROOT, ARCH_DIR)} yielded ${ids} ID(s)`, idCount: ids, titleCount: 0 },
      tablesRead,
      otherTokens,
    };
  }
  return {
    documented,
    templated,
    state: { name: 'documents', collected: true, detail: `${files.length} document(s), ${tablesRead} ID-column table(s)`, idCount: ids, titleCount: documented.length },
    tablesRead,
    otherTokens,
  };
}

/** 33 §7.4's "Property ID" table, counted for `owedNotes` only (it is not an ID column). */
function propertyIdRowCount(): number {
  const doc = join(ARCH_DIR, '33_observability_testing_devops.md');
  if (!existsSync(doc)) return 0;
  return markdownTables(readFileSync(doc, 'utf8'))
    .filter((t) => (t.header[0] ?? '').toLowerCase().startsWith('property id'))
    .reduce((sum, t) => sum + t.rows.length, 0);
}

// ---- Report ----------------------------------------------------------------------------------------------------

const FINDING_ORDER: readonly Finding['code'][] = [
  'source_not_collected',
  'missing_test_built_module',
  'two_modules_one_control',
  'non_canonical_id_in_code',
  'missing_test_check_not_performed',
  'document_id_mentioned_but_not_carried',
  'missing_test_skeleton_module',
  'code_id_without_document_row',
  'legacy_spelling_in_document',
  'templated_document_id',
  'id_owned_by_another_module',
  'id_shaped_title_in_code',
];

/** The four source names `--allow-uncollected` accepts. */
const SOURCE_NAMES = ['documents', 'vitest', 'pgtap', 'playwright'];

async function main(): Promise<void> {
  assertOwnersMatchRegex();
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      tap: { type: 'string' },
      vitest: { type: 'string' },
      playwright: { type: 'string' },
      json: { type: 'boolean', default: false },
      quiet: { type: 'boolean', default: false },
      'max-list': { type: 'string' },
      'allow-uncollected': { type: 'string', multiple: true },
    },
    strict: true,
  });
  const maxList = values['max-list'] === undefined ? 20 : Number.parseInt(values['max-list'], 10);
  if (!Number.isFinite(maxList) || maxList < 0) fail('--max-list must be a non-negative integer');
  const waived = (values['allow-uncollected'] ?? []).flatMap((value) => value.split(','));
  for (const name of waived) {
    if (!SOURCE_NAMES.includes(name)) fail(`--allow-uncollected ${name} is not a source; one of ${SOURCE_NAMES.join(', ')}`);
  }

  const manifests = await loadManifests();
  const moduleStatus = new Map(manifests.map((m) => [m.schema as string, m.status]));

  const documents = collectDocuments(manifests);
  const pgtap = collectPgTap(values.tap ?? undefined);
  const [vitest, playwright] = await Promise.all([
    values.vitest === undefined
      ? collectVitest()
      : readFile(fromRoot(values.vitest), 'utf8').then((text) => {
          const parsed = JSON.parse(text) as unknown;
          if (!Array.isArray(parsed)) fail(`--vitest ${values.vitest ?? ''} is not a \`vitest list --json\` array`);
          const scan = scanVitestList(parsed, REPO_ROOT, sourceReader());
          return {
            scan,
            state: {
              name: 'vitest' as const,
              collected: scan.examined.length > 0,
              detail: `--vitest ${relative(REPO_ROOT, fromRoot(values.vitest ?? ''))}; ${scan.phantoms.length} listed entr(y/ies) rejected as not a test call`,
              idCount: new Set(scan.tests.map((t) => t.id)).size,
              titleCount: scan.examined.length,
            },
            phantoms: scan.phantoms,
          };
        }),
    collectPlaywright(values.playwright),
  ]);

  const tests = [...vitest.scan.tests, ...pgtap.scan.tests, ...playwright.scan.tests];
  const malformed = [...vitest.scan.malformed, ...pgtap.scan.malformed, ...playwright.scan.malformed];
  const examinedTitles = [...vitest.scan.examined, ...pgtap.scan.examined, ...playwright.scan.examined];
  const registry = buildRegistry({
    documented: documents.documented,
    templated: documents.templated,
    tests,
    malformed,
    examined: examinedTitles,
    sources: [documents.state, vitest.state, pgtap.state, playwright.state],
    waived,
    moduleStatus,
  });

  const owed = owedNotes({
    rowsWithManifestCommand: new Set(
      documents.documented.filter((d) => d.rowCommands.length > 0 && !tests.some((t) => t.id === d.id)).map((d) => d.id),
    ).size,
    templated: documents.templated.length,
    ownedByAnotherModule: registry.findings.filter((f) => f.code === 'id_owned_by_another_module').length,
    propertyIdColumnRows: propertyIdRowCount(),
    docsDrift: registry.counts.testedWithoutDocument,
    multiIdTitles: registry.counts.documentedMentionedButNotCarried,
    idShapedTitles: registry.findings.filter((f) => f.code === 'id_shaped_title_in_code').length,
  });

  const out = values.out === undefined ? DEFAULT_OUT : fromRoot(values.out);
  mkdirSync(dirname(out), { recursive: true });
  const artefact = {
    // 33 §7.2 "Output": `test-ids.json` (ID → layer, file, module, commitment), uploaded as a CI artefact; it is
    // also what the A-27 reporter uses.
    generatedAt: new Date().toISOString(),
    spec: '33 §7.2',
    sources: [documents.state, vitest.state, pgtap.state, playwright.state],
    counts: registry.counts,
    vitestPhantoms: vitest.phantoms,
    owed,
    findings: registry.findings,
    ids: registry.entries,
  };
  writeFileSync(out, `${JSON.stringify(artefact, null, 2)}\n`);

  if (values.json) process.stdout.write(`${JSON.stringify(artefact, null, 2)}\n`);

  // --- The human report -----------------------------------------------------------------------------------------
  log('sources (33 §7.2 "Collection"):');
  for (const source of artefact.sources) {
    log(`  ${source.collected ? 'collected    ' : 'NOT COLLECTED'} ${source.name.padEnd(11)} ${String(source.idCount).padStart(4)} id(s) from ${source.titleCount} title(s) — ${source.detail}`);
  }
  if (documents.otherTokens > 0) log(`  documents: ${documents.otherTokens} token(s) in ID columns were neither an ID nor a template (prose such as \`wrk\` RLS tests)`);
  if (vitest.phantoms.length > 0) {
    // Not a finding about the repository: a limit of the source 33 §7.2 names. `vitest list` lists any call whose
    // name merely STARTS with `test`/`it`/`describe`, so these were rejected by checking the source at the
    // location it reported (see `scanVitestList`). They are printed because a helper-generated suite would land
    // here too, and that WOULD be a real gap.
    log(`  vitest: ${vitest.phantoms.length} listed entr(y/ies) were not a test call at the location vitest reported, so they are NOT in the registry:`);
    for (const phantom of vitest.phantoms.slice(0, maxList)) log(`    ${phantom.file}:${phantom.line} callee \`${phantom.callee ?? 'unreadable'}\` — "${phantom.title.slice(0, 120)}"`);
    if (vitest.phantoms.length > maxList) log(`    … and ${vitest.phantoms.length - maxList} more (all of them are in ${relative(REPO_ROOT, out)})`);
  }
  const controlTagged = playwright.scan.tests.filter((t) => t.tags.includes('@control')).length;
  log(`  playwright: ${controlTagged} of ${playwright.scan.tests.length} ID-carrying spec(s) also carry the \`@control\` tag (33 §7.2 states the convention and no check on it)`);

  const c = registry.counts;
  log(
    `registry: ${c.documentedIds} documented id(s), ${c.testedIds} id(s) carried by a test, `
      + `${c.missingTestCheckPerformed ? `${c.documentedWithoutTest} documented with no test` : 'documented-with-no-test NOT CHECKED (a source was not collected)'}, `
      + `${c.documentedMentionedButNotCarried} of those mentioned in a title but not at its start, `
      + `${c.testedWithoutDocument} tested with no document row, `
      + `${c.legacySpellingsInDocuments} legacy spelling(s) in documents, ${c.templatedDocumentIds} templated, `
      + `${c.builtModules} of ${MODULE_SCHEMAS.length} module manifests marked built`,
  );

  if (!values.quiet) {
    for (const code of FINDING_ORDER) {
      const group = registry.findings.filter((f) => f.code === code);
      if (group.length === 0) continue;
      const severity = group[0]?.severity ?? 'warning';
      log(`${severity === 'error' ? 'ERROR' : 'warn '} ${code} × ${group.length}`);
      for (const finding of group.slice(0, maxList)) log(`  ${finding.message}`);
      if (group.length > maxList) log(`  … and ${group.length - maxList} more (all of them are in ${relative(REPO_ROOT, out)})`);
    }
    log('owed — questions 33 §7.2 does not settle, reported rather than guessed:');
    for (const note of owed) {
      log(`  Q: ${note.question}`);
      log(`     why unsettled: ${note.whyUnsettled}`);
      log(`     implemented:   ${note.implemented}`);
      log(`     measured:      ${note.measured}`);
    }
  }

  log(`${relative(REPO_ROOT, out)} written: ${registry.entries.length} id(s), ${c.errors} error(s), ${c.warnings} warning(s)`);
  if (c.errors > 0) {
    log(`${c.errors} error(s) — 33 §7.2 "Errors". Warnings (${c.warnings}) do not fail this gate.`);
    process.exit(1);
  }
  log(`no errors. ${c.warnings} warning(s), which 33 §7.2 does not fail the gate on.`);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? (error.stack ?? error.message) : String(error));
});
