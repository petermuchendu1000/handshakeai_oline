/**
 * The test-ID registry of 33 §7.2 ("Test IDs and the registry"), as pure functions; the CLI is
 * `cli-test-ids.ts` and the root script is `pnpm test:ids`.
 *
 * WHAT THIS IS FOR. 25 stores a control's test name in `ops.enforcement_controls.test_name`, "the same string as
 * the test in the repo" (25 §2.2.22), and A-27 lets a commitment be claimed only while that test passes
 * (33 §7.10 item 4). Nothing made that string true mechanically: `.github/workflows/pr.yml` ran
 * `pnpm run --if-present test:ids` in a step named "Architecture, copy and test-ID checks" and NO `test:ids`
 * script existed anywhere in the repository, so `--if-present` turned the whole check into a no-op and the step
 * reported success while doing two of the three things its name claims. This file is the missing third thing.
 *
 * ID EXTRACTION IS NOT REIMPLEMENTED HERE. `enforcement.ts` already owns `TEST_ID`, `normaliseTestId`,
 * `testIdOf` and `idFromTitles` (and its header records why the A-27 field is `testName` and not `test_id`).
 * This module imports them, so the registry and the evidence file can never disagree about what counts as an ID.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * THE ERROR / WARNING SPLIT IS 33 §7.2's, VERBATIM, AND IT MATTERS
 *
 * §7.2 "Errors": an ID named in a document whose module is marked built (`manifest.status = 'built'`) or whose
 * command exists in a manifest, with no test carrying it; two tests in different modules claiming one control
 * (§16 OBS-C2); an ID that does not match the canonical regex in code.
 * §7.2 "Warnings": test IDs in code with no document row (docs drift); legacy spellings in documents.
 *
 * The split is deliberate and this file does not widen it. A gate that failed on documentation drift on its
 * first run would be switched off by the next person, and the check would be back where it started — a step whose
 * name promises something it does not do. So a documented ID with no test is an ERROR only while its module's
 * manifest says `built`, and a WARNING while the manifest says `skeleton`; the counts are reported separately and
 * both are always printed.
 *
 * WHAT §7.2 DOES NOT SETTLE is reported as owed rather than guessed (see `OWED` below): the second half of the
 * first error clause ("or whose command exists in a manifest"), templated IDs such as
 * `labs.c16_cross_tenant_denial_<table>`, and an ID whose owner prefix is not the module whose test file carries
 * it. Each has its own finding code at `warning`, and `owedNotes()` prints the undecided question with the number
 * of rows each candidate reading would move, so the decision can be taken on numbers.
 * ---------------------------------------------------------------------------------------------------------------
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { TEST_ID, idFromTitles, normaliseTestId, tapAssertion, testIdOf } from './enforcement.ts';

/**
 * 33 §7.2 "Canonical form": the 17 module schemas plus `sec` (the security suites of `30`) and `e2e` (the journey
 * suites of `32` §12.3). `enforcement.ts` holds the same list inside `TEST_ID`; `assertOwnersMatchRegex()` below
 * checks the two against each other at load time, so this is a second spelling of one fact, not a second fact.
 */
export const OWNERS = [
  'iam', 'profile', 'vetting', 'labs', 'staffing', 'work', 'quality', 'pay', 'standing', 'record',
  'ledger', 'delivery', 'comms', 'content', 'support', 'ops', 'platform', 'sec', 'e2e',
] as const;

export type Owner = (typeof OWNERS)[number];

/** The 17 module schemas, in module-number order (03 §1); `sec` and `e2e` own no module document or manifest. */
export const MODULE_SCHEMAS: readonly { readonly no: number; readonly schema: string }[] = [
  { no: 10, schema: 'iam' }, { no: 11, schema: 'profile' }, { no: 12, schema: 'vetting' },
  { no: 13, schema: 'labs' }, { no: 14, schema: 'staffing' }, { no: 15, schema: 'work' },
  { no: 16, schema: 'quality' }, { no: 17, schema: 'pay' }, { no: 18, schema: 'standing' },
  { no: 19, schema: 'record' }, { no: 20, schema: 'ledger' }, { no: 21, schema: 'delivery' },
  { no: 22, schema: 'comms' }, { no: 23, schema: 'content' }, { no: 24, schema: 'support' },
  { no: 25, schema: 'ops' }, { no: 26, schema: 'platform' },
];

/**
 * Fails at load if `OWNERS` and `TEST_ID` have drifted apart. Two lists of owners that disagree is the defect
 * class this whole file exists to catch, so it is not allowed to happen inside the file itself.
 */
export function assertOwnersMatchRegex(): void {
  const expected = `^(${OWNERS.join('|')})(\\.[a-z0-9_]+)+$`;
  if (TEST_ID.source !== expected) {
    throw new Error(`OWNERS and enforcement.ts TEST_ID disagree (33 §7.2 canonical form):\n  OWNERS → ${expected}\n  TEST_ID → ${TEST_ID.source}`);
  }
}

/** An ID-shaped token: a canonical owner followed by `.` or `_`. Used to tell a malformed ID from ordinary prose. */
const ID_SHAPED = new RegExp(`^(${OWNERS.join('|')})[._][A-Za-z0-9_.-]*$`);

/** A document cell token carrying a `<placeholder>`: `labs.c16_cross_tenant_denial_<table>` and friends. */
const TEMPLATED = /[<>]/;

// ---- Layers (33 §7.1) -------------------------------------------------------------------------------------------

/**
 * The §7.1 pyramid row a test file belongs to. Derived from the path because that is where this repository puts
 * the layer: §7.1's "Location" column IS the mapping (a module's `test/unit`, `test/property`, `test/contract`
 * and `test/integration` directories and its `.int.test.ts` suffix, `supabase/tests/database`, `apps/jobs/test`,
 * `apps/e2e`). `apps/web/test/journeys` is L5, not L7, on §7.9's own words: the journey
 * suites "run below the browser … on the L5 harness"; the weekly browser `journeys` project is the L7 one.
 */
export type Layer =
  | 'L1 unit'
  | 'L2 property'
  | 'L3 contract'
  | 'L4 database'
  | 'L5 integration'
  | 'L6 worker'
  | 'L7 e2e';

export function layerOfPath(repoRelative: string): Layer {
  const p = repoRelative.split(sep).join('/');
  if (p.startsWith('supabase/tests/database/')) return 'L4 database';
  if (p.startsWith('apps/e2e/')) return 'L7 e2e';
  if (p.startsWith('apps/jobs/')) return 'L6 worker';
  if (p.startsWith('apps/web/test/journeys/')) return 'L5 integration';
  if (p.includes('.int.test.') || p.includes('/test/integration/')) return 'L5 integration';
  if (p.includes('.prop.test.') || p.includes('/test/property/')) return 'L2 property';
  if (p.includes('.contract.test.') || p.includes('/test/contract/')) return 'L3 contract';
  return 'L1 unit';
}

/**
 * The module schema a test FILE belongs to, or null when it belongs to none. Only module-attributed files take
 * part in the §16 OBS-C2 collision check: `supabase/tests/database/_catalogue/**` carries `platform.catalogue.*`
 * IDs by design, `apps/e2e` carries `e2e.*`, and `tooling/arch` carries other modules' architecture-rule IDs
 * (OBS-C2's own resolution puts `pay.c5.pay_independent_of_invoice` in an architecture test), so counting those
 * as a claim by a second module would make the check cry wolf on the arrangement the documents ask for.
 */
export function moduleOfPath(repoRelative: string): string | null {
  const parts = repoRelative.split(sep).join('/').split('/');
  if (parts[0] === 'modules' && parts[1] !== undefined) return parts[1];
  if (parts[0] === 'supabase' && parts[1] === 'tests' && parts[2] === 'database' && parts[3] !== undefined) {
    const dir = parts[3];
    return dir.startsWith('_') || dir.endsWith('.sql') ? null : dir;
  }
  return null;
}

// ---- Markdown table reading -------------------------------------------------------------------------------------
//
// `tooling/arch/src/docs.ts` has equivalents of the four helpers below (`tables`, `splitRow`, `codeTokens`,
// `section`). They are not imported: `@pantheons/release` would need a new workspace dependency on
// `@pantheons/arch`, which changes the shared `pnpm-lock.yaml`, and this package already typechecks the whole
// ~2300-module graph. They are kept deliberately small and line-numbered, which `docs.ts` is not.

/** One markdown table, with the 1-based line number of its header row. */
export interface MarkdownTable {
  readonly header: readonly string[];
  readonly rows: readonly { readonly cells: readonly string[]; readonly line: number }[];
  readonly headerLine: number;
  /** The nearest preceding ATX heading, e.g. `### 10.1 Invariants`. */
  readonly section: string;
}

/** Splits a table row into trimmed cells. A `|` inside backticks or escaped as `\|` is not a separator. */
export function splitRow(line: string): string[] {
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let current = '';
  let inCode = false;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === '\\' && body[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '`') inCode = !inCode;
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

/** Backtick-quoted tokens of a cell, in order. */
export function codeTokens(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
}

/** Every table in a markdown document: a header row, a `|---|` separator row, then data rows. */
export function markdownTables(text: string): MarkdownTable[] {
  const lines = text.split('\n');
  const out: MarkdownTable[] = [];
  let heading = '';
  let fenced = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (/^#{1,6} /.test(line)) {
      heading = line.replace(/^#+\s*/, '').trim();
      continue;
    }
    const next = lines[i + 1] ?? '';
    if (!line.trim().startsWith('|') || !/^\s*\|?\s*:?-{3,}/.test(next)) continue;
    const header = splitRow(line);
    const rows: { cells: string[]; line: number }[] = [];
    let j = i + 2;
    for (; j < lines.length && (lines[j] ?? '').trim().startsWith('|'); j += 1) {
      rows.push({ cells: splitRow(lines[j] ?? ''), line: j + 1 });
    }
    out.push({ header, rows, headerLine: i + 1, section: heading });
    i = j - 1;
  }
  return out;
}

// ---- Documented IDs --------------------------------------------------------------------------------------------

/**
 * The column headers 33 §7.2 "Collection" points at: "the ID columns of every module document", "the test tables
 * of `30` and `32` §12.3", and "this document's own catalogue and drill tests". Measured against the documents,
 * those columns are headed exactly `Test name` (every module document §1.3 and §10.1, `32` §12.3 is `Suite`),
 * `Test ID` (33 §6.4, §6.5, §10.3), `Test` (30 §5.3, §6.x, §9.x) and `Test family` (30 §4.x).
 *
 * The match is exact, not "a header containing the word test", so `30`'s `| Penetration test |` column is not
 * read as a list of test IDs.
 */
const ID_COLUMN_HEADERS = new Set(['test', 'tests', 'test name', 'test names', 'test id', 'test ids', 'test family', 'suite']);

/** The column that names the commitment a row's control belongs to (module document §1.3). */
const COMMITMENT_COLUMN_HEADERS = new Set(['commitment', 'commitments']);

function normaliseHeader(cell: string): string {
  return cell.replace(/[`*]/g, '').trim().toLowerCase();
}

/** `C5 Paid in Full, On Time` → `C5`; `(C1)` → `C1`. */
function commitmentOf(cell: string): string | null {
  return /\bC(\d{1,2})\b/.exec(cell)?.[0] ?? null;
}

export interface DocumentedId {
  /** Canonical form (legacy prefixes already normalised). */
  readonly id: string;
  /** Exactly as the document writes it, so a legacy spelling can be named in the warning. */
  readonly written: string;
  readonly owner: string;
  readonly doc: string;
  readonly line: number;
  readonly section: string;
  readonly column: string;
  readonly commitment: string | null;
  /** Backticked tokens elsewhere in the row that name a command declared in a module manifest (see `OWED`). */
  readonly rowCommands: readonly string[];
}

/** A document cell token that is ID-shaped but templated, e.g. `sec_cross_tenant_select_<schema>_<table>`. */
export interface TemplatedId {
  readonly written: string;
  readonly doc: string;
  readonly line: number;
  readonly section: string;
}

export interface DocScan {
  readonly ids: readonly DocumentedId[];
  readonly templated: readonly TemplatedId[];
  /** Tokens in an ID column that are neither IDs nor templates (prose such as `` `wrk` RLS tests ``). */
  readonly otherTokens: number;
  readonly tablesRead: number;
}

/**
 * Reads the ID columns of one markdown document. `manifestCommands` is the set of command names declared by any
 * module manifest, in both `pay.AccrueWorkTime` and `AccrueWorkTime` spellings, so `rowCommands` can be filled
 * for the undecided second half of §7.2's first error clause without that reading being enforced.
 */
export function scanDocument(doc: string, text: string, manifestCommands: ReadonlySet<string>): DocScan {
  const ids: DocumentedId[] = [];
  const templated: TemplatedId[] = [];
  let otherTokens = 0;
  let tablesRead = 0;
  for (const table of markdownTables(text)) {
    const idColumns = table.header
      .map((h, index) => ({ index, header: h, key: normaliseHeader(h) }))
      .filter((c) => ID_COLUMN_HEADERS.has(c.key));
    if (idColumns.length === 0) continue;
    tablesRead += 1;
    const commitmentColumn = table.header.findIndex((h) => COMMITMENT_COLUMN_HEADERS.has(normaliseHeader(h)));
    for (const row of table.rows) {
      const rowCommitment = commitmentColumn < 0 ? null : commitmentOf(row.cells[commitmentColumn] ?? '');
      const rowCommands = row.cells
        .flatMap((cell, index) => (idColumns.some((c) => c.index === index) ? [] : codeTokens(cell)))
        .filter((token) => manifestCommands.has(token));
      for (const column of idColumns) {
        for (const written of codeTokens(row.cells[column.index] ?? '')) {
          if (TEMPLATED.test(written)) {
            if (ID_SHAPED.test(written.replace(/[<>]/g, 'x'))) {
              templated.push({ written, doc, line: row.line, section: table.section });
            } else {
              otherTokens += 1;
            }
            continue;
          }
          const id = normaliseTestId(written.trim());
          if (!TEST_ID.test(id)) {
            otherTokens += 1;
            continue;
          }
          ids.push({
            id,
            written: written.trim(),
            owner: id.split('.')[0] ?? '',
            doc,
            line: row.line,
            section: table.section,
            column: column.header,
            commitment: rowCommitment ?? commitmentOf(id.replace(/\./g, ' ').replace(/_/g, ' ')),
            rowCommands,
          });
        }
      }
    }
  }
  return { ids, templated, otherTokens, tablesRead };
}

/**
 * The documents 33 §7.2 "Collection" names: every module document (`docs/architecture/1*.md`, `2*.md`), `30`,
 * `32` and `33` itself.
 *
 * `00_conventions.md` is NOT read although it carries the same §1.3 and §10.1 table headers: it is the module
 * document TEMPLATE, and its rows are placeholders, not controls. §7.2's own glob (`1*.md`, `2*.md`) excludes it.
 */
export function documentFiles(archDir: string): string[] {
  const names = readdirSync(archDir).filter((f) => f.endsWith('.md'));
  return names
    .filter((f) => /^(1|2)\d_/.test(f) || /^(30|32|33)_/.test(f))
    .sort()
    .map((f) => join(archDir, f));
}

// ---- Tests in code ---------------------------------------------------------------------------------------------

export type SourceKind = 'vitest' | 'pgtap' | 'playwright';

export interface CodeTest {
  readonly id: string;
  /** The leading token exactly as the title spells it, so a legacy spelling in code can be named. */
  readonly written: string;
  readonly kind: SourceKind;
  readonly layer: Layer;
  readonly file: string;
  readonly module: string | null;
  readonly title: string;
  /**
   * Playwright tags only. 33 §7.2 says a commitment control "also carr[ies] the tag `@control`"; it states no
   * check on the tag, so this is recorded in `test-ids.json` and counted in the report, never enforced.
   */
  readonly tags: readonly string[];
}

/** A leading token that looks like an ID but is not canonical (33 §7.2: code uses the canonical form only). */
export interface MalformedCodeId {
  readonly written: string;
  readonly kind: SourceKind;
  readonly file: string;
  readonly title: string;
  /** True when `normaliseTestId` could repair it, i.e. it is one of the seven legacy prefixes. */
  readonly legacy: boolean;
}

/** One title (or pgTAP description) the scan looked at, whether or not it carried an ID. */
export interface ExaminedTitle {
  readonly kind: SourceKind;
  readonly file: string;
  readonly title: string;
}

export interface CodeScan {
  readonly tests: readonly CodeTest[];
  readonly malformed: readonly MalformedCodeId[];
  /**
   * Every title examined — the denominator the report prints, and what tells a documented ID that NO test
   * mentions from one a test mentions in the middle of its title (so A-27 will never see a result for it).
   */
  readonly examined: readonly ExaminedTitle[];
}

/**
 * The leading token of a title, by the same rule `testIdOf` uses (33 §7.2 "Carrying the ID": a Vitest test or
 * `describe` title, a pgTAP assertion description and a Playwright title all START with the ID, and a pgTAP
 * description may continue `: detail`).
 */
function leadingToken(title: string): string {
  return title.trim().split(/[\s:]/, 1)[0] ?? '';
}

/**
 * One test's ID, or the malformed token it starts with. The titles are innermost-last (`describe` titles then the
 * test title), which is the order `idFromTitles` scans.
 */
function classifyTitles(titles: readonly string[]): { id: string | null; malformed: string | null } {
  const id = idFromTitles(titles);
  if (id !== null) return { id, malformed: null };
  for (let i = titles.length - 1; i >= 0; i -= 1) {
    const token = leadingToken(titles[i] ?? '');
    if (token !== '' && ID_SHAPED.test(token)) return { id: null, malformed: token };
  }
  return { id: null, malformed: null };
}

/**
 * The separator `vitest list --json` puts between a `describe` title and the test title. It is Vitest's, not
 * ours: a `describe` title that itself contains ` > ` is split here too, which is harmless because only the
 * LEADING token of each piece is ever looked at.
 */
const VITEST_NAME_SEPARATOR = ' > ';

/**
 * The call names Vitest's own collector declares a test or a suite with. Anything else at an entry's reported
 * location is NOT a test, whatever `vitest list` says it is — see `scanVitestList`.
 */
const TEST_CALLEES = new Set(['it', 'test', 'describe', 'suite', 'bench', 'fit', 'xit', 'fdescribe', 'xdescribe']);

/** The identifier that starts at `line`:`column` of a source file, or null. 1-based, as `vitest list` reports. */
export function calleeAt(source: string, line: number, column: number): string | null {
  const text = source.split('\n')[line - 1];
  if (text === undefined) return null;
  return /^([A-Za-z_$][\w$]*)/.exec(text.slice(Math.max(0, column - 1)))?.[1] ?? null;
}

/** One `vitest list --json` entry whose reported location is not a test or suite call (see `scanVitestList`). */
export interface PhantomVitestEntry {
  readonly file: string;
  readonly title: string;
  readonly callee: string | null;
  readonly line: number;
}

/**
 * `vitest list --json` prints `[{ name, file, location }]`, where `name` is the full name joined with ` > `.
 *
 * IT LISTS THINGS THAT ARE NOT TESTS, and the registry must not believe them. Vitest's static collector matches
 * a call by the START of its callee name, so ANY function whose name begins with `test`, `it` or `describe`,
 * called with a string literal, is listed as a test. Measured in this very package:
 * `expect(testIdOf('pay.c5.pay_independent_of_invoice refuses a negative adjustment'))` in
 * `tooling/release/test/enforcement.test.ts` was listed as a test named after that string, so the registry
 * recorded the real C5 control `pay.c5.pay_independent_of_invoice` as COVERED by a line that only checks a
 * parser. Four control IDs arrived that way, and that is the defect this gate exists to catch, one level up.
 * The real run disagrees with the listing: the same file runs 22 tests, not 27.
 *
 * So each entry's reported `location` is checked against the source, with three outcomes, measured over this
 * repository (33 entries where the location is not a plain `it(`):
 *   - the identifier starting there IS one Vitest declares tests with (`TEST_CALLEES`) → kept;
 *   - it is a DIFFERENT identifier → EXCLUDED and returned in `phantoms`. 17 of them: `testIdOf` (8),
 *     `tester` (8, `RuleTester.run` in the ESLint plugin's suite) and `testCommandEnvironment` (1);
 *   - there is NO identifier there (the character is `(`, `]` or `)`) → kept. That is the `test.each([…])('%s →
 *     %s', …)` shape, where Vitest points at the title's argument list rather than at the callee — 16 of them,
 *     every one a real test. Rejecting those would have cost six `describe`-title mentions.
 * Excluding rather than keeping a wrong-identifier entry is the deliberate direction: a false "this control is
 * covered" hides a gap silently, while a false "no test carries it" is a loud warning.
 *
 * `readSource` is passed in so this stays pure; the CLI gives it a cached file reader.
 */
export function scanVitestList(
  entries: readonly unknown[],
  repoRoot: string,
  readSource?: (absolutePath: string) => string | null,
): CodeScan & { readonly phantoms: readonly PhantomVitestEntry[] } {
  const tests: CodeTest[] = [];
  const malformed: MalformedCodeId[] = [];
  const examined: ExaminedTitle[] = [];
  const phantoms: PhantomVitestEntry[] = [];
  for (const raw of entries) {
    const entry = raw as { name?: unknown; file?: unknown; location?: { line?: unknown; column?: unknown } } | null;
    const name = typeof entry?.name === 'string' ? entry.name : '';
    if (name === '') continue;
    const absolute = typeof entry?.file === 'string' ? entry.file : '';
    const file = absolute === '' ? '' : relative(repoRoot, absolute);
    if (readSource !== undefined) {
      const line = typeof entry?.location?.line === 'number' ? entry.location.line : 0;
      const column = typeof entry?.location?.column === 'number' ? entry.location.column : 0;
      const source = absolute === '' || line === 0 ? null : readSource(absolute);
      const callee = source === null ? null : calleeAt(source, line, column);
      if (callee !== null && !TEST_CALLEES.has(callee)) {
        phantoms.push({ file, title: name, callee, line });
        continue;
      }
    }
    examined.push({ kind: 'vitest', file, title: name });
    const parts = name.split(VITEST_NAME_SEPARATOR);
    const { id, malformed: bad } = classifyTitles(parts);
    if (id !== null) {
      const written = parts.map(leadingToken).find((t) => testIdOf(t) === id) ?? id;
      tests.push({ id, written, kind: 'vitest', layer: layerOfPath(file), file, module: moduleOfPath(file), title: name, tags: [] });
    } else if (bad !== null) {
      malformed.push({ written: bad, kind: 'vitest', file, title: name, legacy: TEST_ID.test(normaliseTestId(bad)) });
    }
  }
  return { tests, malformed, examined, phantoms };
}

/** `playwright test --list --reporter=json`: nested `suites`, each with `specs`, each spec a title and tests. */
interface PlaywrightSpec {
  readonly title?: string;
  readonly file?: string;
  readonly tags?: readonly string[];
}
interface PlaywrightSuite {
  readonly title?: string;
  readonly file?: string;
  readonly specs?: readonly PlaywrightSpec[];
  readonly suites?: readonly PlaywrightSuite[];
}

/**
 * `playwright test --list --reporter=json`. `spec.file` is relative to `config.rootDir` (`apps/e2e/tests`), so
 * the repository-relative path is rebuilt from that rather than guessed; `rootDirFallback` is used only when the
 * report carries no `config.rootDir`.
 *
 * One spec is listed once per project it runs in (eight projects in `apps/e2e`), and the registry wants the test
 * rather than its projection onto the project matrix, so identical (file, full name) pairs collapse into one.
 */
export function scanPlaywrightList(report: unknown, repoRoot: string, rootDirFallback: string): CodeScan {
  const tests: CodeTest[] = [];
  const malformed: MalformedCodeId[] = [];
  const examined: ExaminedTitle[] = [];
  const seen = new Set<string>();
  const parsed = report as { suites?: readonly PlaywrightSuite[]; config?: { rootDir?: unknown } } | null;
  const rootDir = typeof parsed?.config?.rootDir === 'string' ? relative(repoRoot, parsed.config.rootDir) : rootDirFallback;
  const walk = (suites: readonly PlaywrightSuite[], chain: readonly string[], file: string): void => {
    for (const suite of suites) {
      const here = [...chain, suite.title ?? ''];
      const suiteFile = suite.file ?? file;
      for (const spec of suite.specs ?? []) {
        const specFile = spec.file ?? suiteFile;
        const path = [rootDir, specFile].filter((part) => part !== '').join('/');
        const titlesHere = [...here, spec.title ?? ''];
        const name = titlesHere.join(' > ');
        const key = `${path}\u0000${name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        examined.push({ kind: 'playwright', file: path, title: name });
        const tags = [...(spec.tags ?? [])];
        const { id, malformed: bad } = classifyTitles(titlesHere);
        if (id !== null) {
          const written = titlesHere.map(leadingToken).find((t) => testIdOf(t) === id) ?? id;
          tests.push({ id, written, kind: 'playwright', layer: layerOfPath(path), file: path, module: moduleOfPath(path), title: name, tags });
        } else if (bad !== null) {
          malformed.push({ written: bad, kind: 'playwright', file: path, title: name, legacy: TEST_ID.test(normaliseTestId(bad)) });
        }
      }
      walk(suite.suites ?? [], here, suiteFile);
    }
  };
  walk(parsed?.suites ?? [], [], '');
  return { tests, malformed, examined };
}

// ---- pgTAP ------------------------------------------------------------------------------------------------------

/**
 * pgTAP assertion descriptions, out of a RAW TAP capture (`pnpm test:db:tap`, `tooling/release/sh/pgtap-tap.sh`).
 *
 * WHY A RUN AND NOT THE `.sql` FILES, MEASURED RATHER THAN ASSUMED. Reading the files statically was tried first,
 * because it needs no database and would let this gate run in `pr.yml`'s `verify` job. It does not work, in both
 * directions, against the 231 files and 4,072 assertions of this repository:
 *   - it MISSES 689 IDs the run carries, because many descriptions are built at run time — the `sec.cross_tenant_*`
 *     family is generated per table by the fixtures of 30 §5.3, and every `<schema>.<table>.append_only.*`
 *     assertion is generated inside `tests.assert_append_only`;
 *   - it INVENTS about 419, because a `'<schema>.<name>'` literal in a pgTAP file is far more often a table name
 *     cast to `regclass`, a notification key, a flag key or an event type than a description:
 *     `'quality.agreement_snapshots'::regclass`, `tests.comms_message('pay.payout_failed', …)`,
 *     `f.key in ('profile.background_checks', …)`. Those invented IDs produced five false
 *     "two modules claim one control" ERRORS on the first run, which is precisely the cry-wolf failure that gets
 *     a gate switched off.
 * So the pgTAP source is a real run, and when there is none it is reported as NOT COLLECTED rather than guessed
 * at (33 §7.2 "Collection"; the CLI's `--allow-uncollected` says what that then suppresses).
 *
 * The capture carries its own file attribution: pg_prove prints `<path>.sql ......` before each file's plan, so
 * every assertion can be attributed to the module whose directory it is in, which the §16 OBS-C2 check needs.
 */
const TAP_FILE_HEADER = /^(\S+\.sql)\s*\.{2,}\s*$/;

export function scanPgTapTap(tap: string): CodeScan {
  const tests: CodeTest[] = [];
  const malformed: MalformedCodeId[] = [];
  const examined: ExaminedTitle[] = [];
  let file = '';
  for (const line of tap.split('\n')) {
    const header = TAP_FILE_HEADER.exec(line.trimEnd());
    if (header !== null) {
      file = header[1] ?? '';
      continue;
    }
    const assertion = tapAssertion(line);
    if (assertion === null || assertion.description === '') continue;
    examined.push({ kind: 'pgtap', file, title: assertion.description });
    const id = testIdOf(assertion.description);
    if (id !== null) {
      tests.push({ id, written: leadingToken(assertion.description), kind: 'pgtap', layer: 'L4 database', file, module: moduleOfPath(file), title: assertion.description, tags: [] });
      continue;
    }
    const token = leadingToken(assertion.description);
    if (token !== '' && ID_SHAPED.test(token)) {
      malformed.push({ written: token, kind: 'pgtap', file, title: assertion.description, legacy: TEST_ID.test(normaliseTestId(token)) });
    }
  }
  return { tests, malformed, examined };
}

/** Every `.sql` file under a directory, recursively, sorted. Used to say how many files a missing run would have. */
export function sqlFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && entry.name.endsWith('.sql')) out.push(path);
    }
  };
  if (!statSync(dir).isDirectory()) throw new Error(`${dir} is not a directory`);
  walk(dir);
  return out;
}

// ---- The registry ----------------------------------------------------------------------------------------------

export type Severity = 'error' | 'warning';

export type FindingCode =
  | 'source_not_collected'
  | 'missing_test_built_module'
  | 'two_modules_one_control'
  | 'non_canonical_id_in_code'
  | 'document_id_mentioned_but_not_carried'
  | 'missing_test_check_not_performed'
  | 'missing_test_skeleton_module'
  | 'code_id_without_document_row'
  | 'legacy_spelling_in_document'
  | 'templated_document_id'
  | 'id_owned_by_another_module'
  | 'id_shaped_title_in_code';

export interface Finding {
  readonly severity: Severity;
  readonly code: FindingCode;
  readonly id: string | null;
  readonly message: string;
}

/** One source of IDs and whether this run actually got it. An uncollected source is a finding, never a zero. */
export interface SourceState {
  readonly name: SourceKind | 'documents';
  readonly collected: boolean;
  /** How it was collected, or why it could not be. */
  readonly detail: string;
  readonly idCount: number;
  readonly titleCount: number;
}

export interface RegistryEntry {
  readonly id: string;
  readonly module: string;
  readonly commitment: string | null;
  readonly layers: readonly Layer[];
  readonly files: readonly string[];
  readonly documents: readonly string[];
}

export interface RegistryInput {
  readonly documented: readonly DocumentedId[];
  readonly templated: readonly TemplatedId[];
  readonly tests: readonly CodeTest[];
  readonly malformed: readonly MalformedCodeId[];
  /** Every title examined, from every collected source: see `CodeScan.examined`. */
  readonly examined: readonly ExaminedTitle[];
  readonly sources: readonly SourceState[];
  /**
   * Source names the caller has waived. 33 §7.2 has no waiver; the CLI's `--allow-uncollected` does, for the one
   * job that genuinely cannot hold the source (`pr.yml`'s `verify` has no database, so no pgTAP run). A waived
   * source is still printed as NOT COLLECTED and still stops the "documented ID with no test" check from running
   * at all — it is never read as "nothing missing".
   */
  readonly waived: readonly string[];
  /** `manifest.status` per module schema (33 §7.2 first error clause). */
  readonly moduleStatus: ReadonlyMap<string, 'skeleton' | 'built'>;
}

export interface RegistryResult {
  readonly entries: readonly RegistryEntry[];
  readonly findings: readonly Finding[];
  readonly counts: {
    readonly documentedIds: number;
    readonly testedIds: number;
    /** False when a source was not collected: the check is not run at all rather than run on a partial set. */
    readonly missingTestCheckPerformed: boolean;
    readonly documentedWithoutTest: number;
    /** Of those, the ones a test title mentions somewhere other than its start (see the finding's comment). */
    readonly documentedMentionedButNotCarried: number;
    readonly testedWithoutDocument: number;
    readonly legacySpellingsInDocuments: number;
    readonly templatedDocumentIds: number;
    readonly builtModules: number;
    readonly errors: number;
    readonly warnings: number;
  };
}

/**
 * Builds the registry and classifies every finding. Pure: every source has already been collected (or declared
 * uncollected) by the caller.
 */
export function buildRegistry(input: RegistryInput): RegistryResult {
  const findings: Finding[] = [];

  // An uncollected source is an ERROR, not an empty set. 33 §7.2's whole point is that absent evidence must not
  // read as passing evidence, and `cli-collect.ts` already refuses to write an empty report for the same reason.
  // A source the caller waived is a warning instead — and either way the missing-test check below does not run.
  for (const source of input.sources) {
    if (source.collected) continue;
    const waived = input.waived.includes(source.name);
    findings.push({
      severity: waived ? 'warning' : 'error',
      code: 'source_not_collected',
      id: null,
      message: `source ${source.name} was NOT collected${waived ? ' (waived by --allow-uncollected)' : ''}: ${source.detail}. An uncollected source is not "nothing missing" (33 §7.2 "Collection").`,
    });
  }
  const missingTestCheckPerformed = input.sources.every((s) => s.collected);

  const byId = new Map<string, CodeTest[]>();
  for (const test of input.tests) {
    const list = byId.get(test.id);
    if (list === undefined) byId.set(test.id, [test]);
    else list.push(test);
  }

  const documentedById = new Map<string, DocumentedId[]>();
  for (const row of input.documented) {
    const list = documentedById.get(row.id);
    if (list === undefined) documentedById.set(row.id, [row]);
    else list.push(row);
  }

  // --- Errors ---------------------------------------------------------------------------------------------------

  // 33 §7.2: "an ID that does not match the canonical regex in code".
  //
  // ONLY ONE CASE IS UNAMBIGUOUS, and the measurement says why the line is drawn there. A leading token of a
  // legacy spelling (`plt_`, `prf_`, `vet_`, `labs_`, `wrk_`, `iam_`, `sec_`) can be nothing but an ID written
  // the old way: §7.2's "Legacy spelling" row and §16 OBS-C1 say code uses the canonical form only, and
  // `normaliseTestId` repairs exactly those seven. That is the error.
  //
  // Every OTHER ID-shaped-but-not-canonical token is a warning, because §7.2 gives no way to tell an intended ID
  // from an ordinary title that happens to start with a dotted name. On the first run over this repository, 296
  // such tokens were found and every one of them was a COMMAND name used as a `describe` title
  // (`iam.ScheduleAccountDeletion (C5, I-10-01) > …`, `pay.AccrueWorkTime > …`), not a malformed ID. Failing the
  // gate on those would have failed it 296 times on its first run, and the next person would have removed it.
  for (const bad of input.malformed) {
    if (bad.legacy) {
      findings.push({
        severity: 'error',
        code: 'non_canonical_id_in_code',
        id: null,
        message: `${bad.file}: ${bad.kind} test carries the legacy spelling \`${bad.written}\` (normalises to \`${normaliseTestId(bad.written)}\`); 33 §7.2 and §16 OBS-C1 say code uses the canonical form only — "${bad.title}"`,
      });
    } else {
      findings.push({
        severity: 'warning',
        code: 'id_shaped_title_in_code',
        id: null,
        message: `${bad.file}: ${bad.kind} title starts with \`${bad.written}\`, which is ID-shaped but not canonical; it is most likely a command name used as a title, not a malformed ID (33 §7.2 gives no rule to tell them apart) — "${bad.title}"`,
      });
    }
  }

  // 33 §7.2 / §16 OBS-C2: "two tests in different modules claiming one control". After canonicalisation that is
  // one ID carried by tests under two different modules' trees. Files with no module attribution
  // (`_catalogue`, `apps/e2e`, `tooling/arch`, `packages/*`) do not count as a claim — see `moduleOfPath`.
  for (const [id, tests] of byId) {
    const modules = [...new Set(tests.map((t) => t.module).filter((m): m is string => m !== null))].sort();
    if (modules.length > 1) {
      findings.push({
        severity: 'error',
        code: 'two_modules_one_control',
        id,
        message: `\`${id}\` is carried by tests in ${modules.length} modules (${modules.join(', ')}); 33 §16 OBS-C2 and ADR-0027 item 2 are one control, one test, one owner. Files: ${[...new Set(tests.map((t) => t.file))].join(', ')}`,
      });
    }
  }

  // 33 §7.2 first error clause: a documented ID whose module is marked built, with no test carrying it.
  //
  // IT DOES NOT RUN AT ALL on an incomplete set of sources. With (say) no pgTAP run, every control whose only
  // test is a pgTAP assertion — 38 of the 57 seeded into `ops.enforcement_controls`, per
  // `tooling/release/sh/pgtap-tap.sh` — would be reported as having no test. A check that is wrong in that many
  // places is worse than one that says it did not run.
  let documentedWithoutTest = 0;
  if (!missingTestCheckPerformed) {
    const uncollected = input.sources.filter((s) => !s.collected).map((s) => s.name);
    findings.push({
      severity: 'warning',
      code: 'missing_test_check_not_performed',
      id: null,
      message: `the "documented ID with no test carrying it" check of 33 §7.2 was NOT performed, because ${uncollected.join(' and ')} ${uncollected.length === 1 ? 'was' : 'were'} not collected. ${documentedById.size} documented id(s) were therefore not checked against the code. Run \`pnpm test:db:tap\` and pass \`--tap\` (the \`db\` job of pr.yml and the \`build-test\` job of main.yml do) for the complete check.`,
    });
  }
  for (const [id, rows] of missingTestCheckPerformed ? documentedById : new Map<string, DocumentedId[]>()) {
    if (byId.has(id)) continue;
    documentedWithoutTest += 1;
    const owner = rows[0]?.owner ?? '';
    const status = input.moduleStatus.get(owner);
    const where = rows.map((r) => `${r.doc}:${r.line} (${r.section})`).join('; ');
    // A DIFFERENT DEFECT WITH THE SAME COUNT: the ID is in a test title, but not where 33 §7.2 says to put it
    // ("the test or `describe` title starts with the ID"). When this check was first run it found seven, among
    // them `test('iam.grant_above_read_requires_two_people, iam.grant_mirrors_to_client_audit and
    // iam.grant_requires_expiry', …)`, which named three controls in one title and carried NONE of them —
    // only the LEADING token is the ID, and the comma after the first made even that non-canonical. Neither
    // this registry nor the A-27 reporter (`parseVitest`, same `testIdOf`) produces a result for such an ID, so
    // 25 records it as `error` and revokes its commitment: three of the seven were registered in
    // `ops.enforcement_controls` against C1, C3 and C5. All seven titles have since been split into one case per
    // control, so the count is 0; the check stays because the format is one edit away from coming back.
    // Worth separating from "no test at all".
    const mention = input.examined.find((t) => t.title.includes(id));
    const severity: Severity = status === 'built' ? 'error' : 'warning';
    if (mention !== undefined) {
      findings.push({
        severity,
        code: 'document_id_mentioned_but_not_carried',
        id,
        message:
          `\`${id}\` is named in a document and APPEARS IN a ${mention.kind} title, but not at its start, so no test `
          + `carries it (33 §7.2 "Carrying the ID") and A-27 will record it as never run. ${mention.file}: `
          + `"${mention.title}". Named at ${where}. \`${owner}\`'s manifest is \`${status ?? 'not a module schema'}\``,
      });
    } else {
      findings.push({
        severity,
        code: status === 'built' ? 'missing_test_built_module' : 'missing_test_skeleton_module',
        id,
        message:
          `\`${id}\` is named in a document and no test anywhere carries or even mentions it; \`${owner}\`'s manifest `
          + `is \`${status ?? 'not a module schema'}\`, so 33 §7.2 makes this ${severity === 'error' ? 'an error' : 'a warning'}. Named at ${where}`,
      });
    }
  }

  // --- Warnings -------------------------------------------------------------------------------------------------

  // 33 §7.2: "test IDs in code with no document row (docs drift)".
  let testedWithoutDocument = 0;
  for (const [id, tests] of byId) {
    if (documentedById.has(id)) continue;
    testedWithoutDocument += 1;
    findings.push({
      severity: 'warning',
      code: 'code_id_without_document_row',
      id,
      message: `\`${id}\` is carried by ${tests.length} test case(s) but no document row names it (33 §7.2 docs drift). First: ${tests[0]?.file ?? ''}`,
    });
  }

  // 33 §7.2: "legacy spellings in documents".
  let legacySpellings = 0;
  for (const row of input.documented) {
    if (row.written === row.id) continue;
    legacySpellings += 1;
    findings.push({
      severity: 'warning',
      code: 'legacy_spelling_in_document',
      id: row.id,
      message: `${row.doc}:${row.line} writes \`${row.written}\`; the canonical form is \`${row.id}\` (33 §7.2 "Legacy spelling", §16 OBS-C1, 35 R-146)`,
    });
  }

  // NOT SETTLED BY §7.2 (see `OWED`): a documented ID with a `<placeholder>` stands for a family of generated
  // tests, so it can be neither matched nor demanded. Reported so the count is visible, never an error.
  for (const row of input.templated) {
    findings.push({
      severity: 'warning',
      code: 'templated_document_id',
      id: null,
      message: `${row.doc}:${row.line} names the templated ID \`${row.written}\` (${row.section}); 33 §7.2 gives no rule for a generated family, so it is neither matched against a test nor demanded`,
    });
  }

  // NOT SETTLED BY §7.2 (see `OWED`): one module's tree carrying another owner's ID. §16 OBS-C2's resolution
  // puts `pay.c5.pay_independent_of_invoice` in `tooling/arch`, which is unattributed and so not reported here;
  // this is the case where a MODULE other than the owner carries it alone.
  for (const [id, tests] of byId) {
    const owner = id.split('.')[0] ?? '';
    const modules = [...new Set(tests.map((t) => t.module).filter((m): m is string => m !== null))];
    if (modules.length === 1 && modules[0] !== owner && input.moduleStatus.has(owner)) {
      findings.push({
        severity: 'warning',
        code: 'id_owned_by_another_module',
        id,
        message: `\`${id}\` is owned by \`${owner}\` but its only test lives under \`modules/${modules[0]}\` (${tests[0]?.file ?? ''}); 33 §7.2 makes only TWO claiming modules an error`,
      });
    }
  }

  // --- The registry file ----------------------------------------------------------------------------------------

  const entries: RegistryEntry[] = [...byId.keys()]
    .concat([...documentedById.keys()].filter((id) => !byId.has(id)))
    .sort((a, b) => a.localeCompare(b))
    .map((id) => {
      const tests = byId.get(id) ?? [];
      const rows = documentedById.get(id) ?? [];
      return {
        id,
        module: id.split('.')[0] ?? '',
        commitment: rows.find((r) => r.commitment !== null)?.commitment ?? null,
        layers: [...new Set(tests.map((t) => t.layer))].sort(),
        files: [...new Set(tests.map((t) => t.file))].sort(),
        documents: [...new Set(rows.map((r) => `${r.doc}:${r.line}`))].sort(),
      };
    });

  const errors = findings.filter((f) => f.severity === 'error').length;
  return {
    entries,
    findings,
    counts: {
      documentedIds: documentedById.size,
      testedIds: byId.size,
      missingTestCheckPerformed,
      documentedWithoutTest,
      documentedMentionedButNotCarried: findings.filter((f) => f.code === 'document_id_mentioned_but_not_carried').length,
      testedWithoutDocument,
      legacySpellingsInDocuments: legacySpellings,
      templatedDocumentIds: input.templated.length,
      builtModules: [...input.moduleStatus.values()].filter((s) => s === 'built').length,
      errors,
      warnings: findings.length - errors,
    },
  };
}

/**
 * What 33 §7.2 leaves open. Printed on every run so an undecided rule stays visible instead of becoming whatever
 * this file happened to do. `counts` are filled by the CLI so each question comes with the number of rows the
 * reading would move.
 */
export interface OwedNote {
  readonly question: string;
  readonly whyUnsettled: string;
  readonly implemented: string;
  readonly measured: string;
}

export function owedNotes(measurements: {
  readonly rowsWithManifestCommand: number;
  readonly templated: number;
  readonly ownedByAnotherModule: number;
  readonly propertyIdColumnRows: number;
  readonly docsDrift: number;
  readonly multiIdTitles: number;
  readonly idShapedTitles: number;
}): OwedNote[] {
  return [
    {
      question:
        '33 §7.2 Errors, second half of the first clause: "An ID named in a document whose module is marked built '
        + '(`manifest.status = \'built\'`) or whose command exists in a manifest, with no test carrying it."',
      whyUnsettled:
        'The relative clause has two readings and §7.2 settles neither. (A) it qualifies the MODULE — a module is '
        + 'strict once any of its commands is in a manifest; every one of the 17 manifests already lists its full '
        + 'command set (they are generated from the documents by `tooling/arch`), so reading A makes all 17 modules '
        + 'strict immediately and `manifest.status` pointless. (B) it qualifies the ROW — a documented test row whose '
        + '"Enforced by" column names a command that exists in a manifest. Reading B is the only one under which '
        + '`status` still means anything, but it still fires on rows whose command is declared and not yet written.',
      implemented:
        'Only the unambiguous half: `manifest.status = \'built\'`. A documented ID with no test is an error for a built '
        + 'module and a warning for a skeleton one.',
      measured: `reading B would turn ${measurements.rowsWithManifestCommand} further documented IDs into errors today`,
    },
    {
      question: 'How does the registry treat a templated documented ID such as `labs.c16_cross_tenant_denial_<table>` or `sec_cross_tenant_select_<schema>_<table>`?',
      whyUnsettled:
        '§7.2 gives one canonical regex and no placeholder syntax, while 30 §5.3 and 13 §1.3 deliberately name '
        + 'families generated per table ("generated for every table with `lab_org_id`"). Expanding the family needs the '
        + 'table list, which is a database question, and 30 §5.3 already says "a migration that adds a table with '
        + '`lab_org_id` and no generated test fails the RLS linter" — a different gate.',
      implemented: 'Counted and listed as a warning; never matched against a test and never demanded.',
      measured: `${measurements.templated} templated IDs in the documents`,
    },
    {
      question: 'Is one module\'s tree carrying another owner\'s ID a defect?',
      whyUnsettled: '§7.2 makes only "two tests in DIFFERENT modules claiming one control" an error; it says nothing about one.',
      implemented: 'Warning only.',
      measured: `${measurements.ownedByAnotherModule} such IDs`,
    },
    {
      question: 'Does "this document\'s own catalogue and drill tests" include 33 §7.4\'s property table?',
      whyUnsettled:
        '§7.2 "Collection" names the catalogue tests (§6.4, §6.5) and the drill tests (§10.3) of 33 and nothing else; '
        + '§7.4\'s column is headed "Property ID (module document ID where one exists)", and most of its rows repeat a '
        + 'module §10.1 row.',
      implemented: 'Not collected — the column header is not an ID column.',
      measured: `${measurements.propertyIdColumnRows} rows in that table`,
    },
    {
      question: 'Which "test ID in code with no document row" is actually drift worth a warning?',
      whyUnsettled:
        '§7.2 warns on every one, but §6.5 GENERATES a per-table suite for every module (`<schema>.rls.<table>_…`, '
        + '`<schema>.<table>.append_only.…`, `sec.cross_tenant_*_<schema>_<table>`) and no document enumerates those '
        + 'rows — §6.5 says so itself ("generated from the manifest; IDs per module"). So the count measures the size '
        + 'of the generated suites far more than it measures drift, and the handful of real drift cases are lost in it.',
      implemented: 'Warned on every one, as §7.2 says, and the full list is in test-ids.json rather than the log.',
      measured: `${measurements.docsDrift} ids in code with no document row`,
    },
    {
      question: 'May one test title carry several IDs, and may an ID appear anywhere but at the start?',
      whyUnsettled:
        '§7.2 says the title "starts with the ID" and that "several cases may share one ID" — the converse (one case, '
        + 'several IDs) is not provided for, and `testIdOf` in `enforcement.ts` reads the leading token only, so a '
        + 'title naming three controls carries none of them. The same is true of the A-27 reporter, which is the '
        + 'consequence: 25 records each as `error` and revokes the commitment. The seven such titles this check '
        + 'first found have been split into one case per ID, so the count below is now 0; the rule itself is still '
        + 'unwritten, so nothing stops the next multi-ID title.',
      implemented:
        'Reported as `document_id_mentioned_but_not_carried`, separately from "no test at all", with the title that '
        + 'mentions it. Also reported: titles that start with an ID-shaped but non-canonical token (nearly all of them '
        + 'command names used as `describe` titles), as a warning and not an error.',
      measured: `${measurements.multiIdTitles} documented ids mentioned in a title but not carried; ${measurements.idShapedTitles} id-shaped non-canonical leading tokens`,
    },
  ];
}
