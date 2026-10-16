/**
 * `.enforcement/results.json`: the A-27 evidence file (36 §3 "Enforcement results file", 33 §7.2 "Reporting to
 * A-27", 33 §5.3 step 6, 25 §4.10, ADR-0027). Pure parsing and merging; the CLI is `cli-enforcement.ts`.
 *
 * THE CONSUMER'S SCHEMA IS THE SHAPE. `main.yml`'s `report` job posts this file to
 * `POST /api/jobs/ops.record_enforcement_tests`, whose command is `ops.RecordEnforcementTests`
 * (`modules/ops/src/commands/jobs.ts`). Its zod input is the whole of the file's shape:
 *
 *     commitSha    z.string().regex(/^[0-9a-f]{40}$/)
 *     environment  z.enum(['ci', 'staging']).default('ci')
 *     ciRunUrl     z.string().regex(/^https:\/\/github\.com\//).optional()
 *     runAt        z.iso.datetime({ offset: true })
 *     results      z.array(z.object({ testName: z.string().min(3).max(200),
 *                                     outcome: z.enum(['pass','fail','error','skipped']) })).max(5000)
 *
 * WHERE THAT DISAGREES WITH THE DOCUMENTS, the consumer wins and the difference is recorded here:
 *   - 33 §7.2 says the `report` job merges the three result formats into `{test_id, outcome}` rows. The command's
 *     field is `testName`, not `test_id`, and `ops.enforcement_controls.test_name` is what it is matched against.
 *     `testName` is used.
 *   - 33 §7.2 says the post carries `run_kind = ci`. `ops.RecordEnforcementTests` has no such input: its handler
 *     passes `runKind: 'ci'` itself on every row. The field is therefore NOT written into the file.
 *   - 33 §7.2 says the reporter "asks production for the registered control test names
 *     (`GET /api/jobs/ops.list_enforcement_tests`)" and posts a registered name that did not run as `error`. That
 *     fill-in is already done by the command, which computes `missing` from `ops.enforcement_controls` and records
 *     each as `error` — so this reporter does no network call and invents no row for a test it never saw. It
 *     reports only what the three result files actually contain.
 *
 * ONE DERIVATION IS NOT IN ANY DOCUMENT and is called out rather than hidden: 33 §7.2 allows several cases to
 * share one test ID but does not say how their outcomes merge. `mergeOutcome` takes the worst (fail > error >
 * skipped > pass), because 25 auto-revokes claimability on a failure: a control counts as passing only when every
 * case carrying its ID passed.
 */

/** `ops.RecordEnforcementTests.input.results[].outcome`. */
export type Outcome = 'pass' | 'fail' | 'error' | 'skipped';

/** One row of `ops.RecordEnforcementTests.input.results[]`. */
export interface EnforcementResult {
  readonly testName: string;
  readonly outcome: Outcome;
}

/** The whole file: `ops.RecordEnforcementTests.input`. `ciRunUrl` is omitted when there is none, as it is optional. */
export interface EnforcementResultsFile {
  readonly commitSha: string;
  readonly environment: 'ci' | 'staging';
  readonly ciRunUrl?: string;
  readonly runAt: string;
  readonly results: readonly EnforcementResult[];
}

/** 33 §7.2 "Canonical form", verbatim: the 17 module schemas plus `sec` and `e2e`. */
export const TEST_ID =
  /^(iam|profile|vetting|labs|staffing|work|quality|pay|standing|record|ledger|delivery|comms|content|support|ops|platform|sec|e2e)(\.[a-z0-9_]+)+$/;

/** 33 §7.2 "Legacy spelling": the seven prefixes the registry normalises, in that table's order. */
const LEGACY_PREFIXES: readonly (readonly [string, string])[] = [
  ['plt_', 'platform.'],
  ['prf_', 'profile.'],
  ['vet_', 'vetting.'],
  ['labs_', 'labs.'],
  ['wrk_', 'work.'],
  ['iam_', 'iam.'],
  ['sec_', 'sec.'],
];

/** `ops.RecordEnforcementTests.input.results[].testName`: min 3, max 200. */
const NAME_MIN = 3;
const NAME_MAX = 200;

/** `ops.RecordEnforcementTests.input.results` takes at most 5000 rows. */
export const MAX_RESULTS = 5000;

/**
 * The test ID a title carries, or null. 33 §7.2 "Carrying the ID": a Vitest test or `describe` title, a pgTAP
 * assertion description and a Playwright title all START with the ID, and a pgTAP description may continue
 * `: detail`. So the candidate is the leading token up to the first whitespace or colon — nothing is searched for
 * inside a sentence, because a title that merely mentions an ID is not a test carrying it.
 */
export function testIdOf(title: string): string | null {
  const token = title.trim().split(/[\s:]/, 1)[0] ?? '';
  if (token === '') return null;
  const canonical = normaliseTestId(token);
  if (!TEST_ID.test(canonical)) return null;
  if (canonical.length < NAME_MIN || canonical.length > NAME_MAX) return null;
  return canonical;
}

/** 33 §7.2: the registry normalises the seven legacy prefixes; code and 25 use the canonical form only. */
export function normaliseTestId(id: string): string {
  for (const [legacy, canonical] of LEGACY_PREFIXES) {
    if (id.startsWith(legacy)) return `${canonical}${id.slice(legacy.length)}`;
  }
  return id;
}

/**
 * The first ID found scanning innermost title outward: a test's own ID is more specific than its `describe`'s.
 * Exported for `test-ids.ts`, so the registry of 33 §7.2 and this evidence file cannot disagree about what
 * counts as a test carrying an ID.
 */
export function idFromTitles(titles: readonly string[]): string | null {
  for (let i = titles.length - 1; i >= 0; i -= 1) {
    const id = testIdOf(titles[i] ?? '');
    if (id !== null) return id;
  }
  return null;
}

const SEVERITY: Readonly<Record<Outcome, number>> = { pass: 0, skipped: 1, error: 2, fail: 3 };

/** The worst of two outcomes (see the header: 25 auto-revokes on fail, so one failing case fails the control). */
export function mergeOutcome(a: Outcome, b: Outcome): Outcome {
  return SEVERITY[b] > SEVERITY[a] ? b : a;
}

// ---- Vitest JSON (`vitest run --reporter=json`) ------------------------------------------------------------------

interface VitestAssertion {
  readonly ancestorTitles?: readonly string[];
  readonly title?: string;
  readonly fullName?: string;
  readonly status?: string;
}
interface VitestFile {
  readonly assertionResults?: readonly VitestAssertion[];
}
interface VitestReport {
  readonly testResults?: readonly VitestFile[];
}

/** Vitest's (Jest-compatible) statuses. Anything else is `error`: an unreadable status is not evidence of a pass. */
function vitestOutcome(status: string | undefined): Outcome {
  if (status === 'passed') return 'pass';
  if (status === 'failed') return 'fail';
  if (status === 'pending' || status === 'skipped' || status === 'todo' || status === 'disabled') return 'skipped';
  return 'error';
}

export function parseVitest(report: unknown): EnforcementResult[] {
  const files = (report as VitestReport | null)?.testResults ?? [];
  const out: EnforcementResult[] = [];
  for (const file of files) {
    for (const assertion of file.assertionResults ?? []) {
      const titles = [...(assertion.ancestorTitles ?? []), assertion.title ?? ''];
      const id = idFromTitles(titles) ?? testIdOf(assertion.fullName ?? '');
      if (id === null) continue;
      out.push({ testName: id, outcome: vitestOutcome(assertion.status) });
    }
  }
  return out;
}

// ---- pgTAP TAP (`supabase test db`) -----------------------------------------------------------------------------

const TAP_LINE = /^\s*(not\s+ok|ok)\b[^\S\n]*(\d+)?[^\S\n]*(?:-[^\S\n]*)?(.*)$/i;
const TAP_DIRECTIVE = /#\s*(skip|todo)\b/i;

/** One TAP 13 result line, read apart from any test ID: `test-ids.ts` reads the same lines for the registry. */
export interface TapAssertion {
  readonly description: string;
  readonly failed: boolean;
  /** `# SKIP` or `# TODO` was on the line. */
  readonly directive: boolean;
}

/**
 * One TAP 13 result line, or null for anything else. Exported so the registry of 33 §7.2 and this evidence file
 * read a pg_prove capture with ONE parser; `parseTap` is this plus `testIdOf` and the outcome mapping.
 */
export function tapAssertion(line: string): TapAssertion | null {
  const match = TAP_LINE.exec(line);
  if (match === null) return null;
  const rest = match[3] ?? '';
  const hash = rest.indexOf('#');
  return {
    description: (hash === -1 ? rest : rest.slice(0, hash)).trim(),
    failed: /^not/i.test(match[1] ?? ''),
    directive: TAP_DIRECTIVE.test(rest),
  };
}

/**
 * TAP 13 result lines only. A `# SKIP` or `# TODO` directive makes the assertion `skipped` whatever the `ok`
 * says — a skipped assertion asserted nothing, and counting it as a pass would claim coverage that did not run.
 */
export function parseTap(tap: string): EnforcementResult[] {
  const out: EnforcementResult[] = [];
  for (const line of tap.split('\n')) {
    const assertion = tapAssertion(line);
    if (assertion === null) continue;
    const id = testIdOf(assertion.description);
    if (id === null) continue;
    out.push({ testName: id, outcome: assertion.directive ? 'skipped' : assertion.failed ? 'fail' : 'pass' });
  }
  return out;
}

// ---- Playwright JSON (`playwright test --reporter=json`) --------------------------------------------------------

interface PlaywrightTest {
  readonly status?: string;
}
interface PlaywrightSpec {
  readonly title?: string;
  readonly tests?: readonly PlaywrightTest[];
}
interface PlaywrightSuite {
  readonly title?: string;
  readonly specs?: readonly PlaywrightSpec[];
  readonly suites?: readonly PlaywrightSuite[];
}
interface PlaywrightReport {
  readonly suites?: readonly PlaywrightSuite[];
}

/** Playwright's per-test outcome. `flaky` passed only on a retry, so it is a failure for evidence purposes. */
function playwrightOutcome(status: string | undefined): Outcome {
  if (status === 'expected') return 'pass';
  if (status === 'unexpected' || status === 'flaky') return 'fail';
  if (status === 'skipped') return 'skipped';
  return 'error';
}

export function parsePlaywright(report: unknown): EnforcementResult[] {
  const out: EnforcementResult[] = [];
  const walk = (suites: readonly PlaywrightSuite[], titles: readonly string[]): void => {
    for (const suite of suites) {
      const here = [...titles, suite.title ?? ''];
      for (const spec of suite.specs ?? []) {
        const id = idFromTitles([...here, spec.title ?? '']);
        if (id === null) continue;
        for (const test of spec.tests ?? []) out.push({ testName: id, outcome: playwrightOutcome(test.status) });
      }
      walk(suite.suites ?? [], here);
    }
  };
  walk((report as PlaywrightReport | null)?.suites ?? [], []);
  return out;
}

// ---- Merge ------------------------------------------------------------------------------------------------------

/** One row per test ID, sorted, with the worst outcome of every case that carried it. */
export function mergeResults(rows: readonly EnforcementResult[]): EnforcementResult[] {
  const byName = new Map<string, Outcome>();
  for (const row of rows) {
    const current = byName.get(row.testName);
    byName.set(row.testName, current === undefined ? row.outcome : mergeOutcome(current, row.outcome));
  }
  return [...byName.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([testName, outcome]) => ({ testName, outcome }));
}

/**
 * What `splitByRegistered` found: the rows `ops.RecordEnforcementTests` will accept, and the names it would
 * reject.
 */
export interface RegisteredSplit {
  readonly kept: readonly EnforcementResult[];
  readonly unregistered: readonly string[];
}

/**
 * Drops every row whose name is not a registered active control, because an extra row is NOT harmless here:
 * `ops.RecordEnforcementTests` fails the WHOLE batch on the first unknown name ("Unknown names are rejected
 * loudly … nothing counts as coverage", `modules/ops/src/commands/jobs.ts`, `OPS.UNKNOWN_TEST_NAME`, 35 R-146).
 * One ordinary unit test whose title happens to begin with a `<schema>.<word>` token is enough to record zero
 * coverage for the run — `modules/platform/test/unit/cron.test.ts` alone yields `platform.cron.parses`,
 * `platform.cron.next` and `platform.cron.slot`, none of which is one of the 59 controls
 * `ops.enforcement_controls` is seeded with.
 *
 * The registered set comes from `ops.list_enforcement_tests` (33 §7.2: the reporter "asks production for the
 * registered control test names"), which is why that endpoint is in `CI_ALLOWED_JOBS` beside the recording one.
 * Note this is the OPPOSITE direction to the fill-in 33 §7.2 also describes: a registered control that did not
 * run is added as `error` by the command itself, so this filter never invents a row, it only removes one the
 * command would refuse.
 */
export function splitByRegistered(results: readonly EnforcementResult[], known: readonly string[]): RegisteredSplit {
  const registered = new Set(known.map(normaliseTestId));
  const kept = results.filter((r) => registered.has(r.testName));
  const unregistered = results.filter((r) => !registered.has(r.testName)).map((r) => r.testName);
  return { kept, unregistered };
}

export interface ReporterInput {
  readonly commitSha: string;
  readonly runAt: string;
  readonly environment?: 'ci' | 'staging';
  readonly ciRunUrl?: string;
  readonly vitest?: unknown;
  readonly tap?: string;
  readonly playwright?: unknown;
}

/** `ops.RecordEnforcementTests.input.ciRunUrl`: `/^https:\/\/github\.com\//`, and it is optional. */
const CI_RUN_URL = /^https:\/\/github\.com\//;
const FULL_SHA = /^[0-9a-f]{40}$/;
const OFFSET_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function buildResultsFile(input: ReporterInput): EnforcementResultsFile {
  const results = mergeResults([
    ...(input.vitest === undefined ? [] : parseVitest(input.vitest)),
    ...(input.tap === undefined ? [] : parseTap(input.tap)),
    ...(input.playwright === undefined ? [] : parsePlaywright(input.playwright)),
  ]);
  return {
    commitSha: input.commitSha,
    // 33 §5.3 step 6 and §7.2: `main.yml` reports with `environment = ci`.
    environment: input.environment ?? 'ci',
    ...(input.ciRunUrl !== undefined && CI_RUN_URL.test(input.ciRunUrl) ? { ciRunUrl: input.ciRunUrl } : {}),
    runAt: input.runAt,
    results,
  };
}

/** The rules of `ops.RecordEnforcementTests.input` that a malformed file would trip, checked before it is written. */
export function checkResultsFile(file: EnforcementResultsFile): string[] {
  const errors: string[] = [];
  if (!FULL_SHA.test(file.commitSha)) errors.push(`commitSha must be 40 lower-case hex characters: ${file.commitSha}`);
  if (!OFFSET_DATETIME.test(file.runAt)) errors.push(`runAt must be an ISO date-time with an offset: ${file.runAt}`);
  if (file.ciRunUrl !== undefined && !CI_RUN_URL.test(file.ciRunUrl)) errors.push(`ciRunUrl must start with https://github.com/: ${file.ciRunUrl}`);
  if (file.results.length > MAX_RESULTS) errors.push(`results has ${file.results.length} rows; ops.RecordEnforcementTests takes at most ${MAX_RESULTS}`);
  for (const r of file.results) {
    if (!TEST_ID.test(r.testName)) errors.push(`testName ${r.testName} is not canonical (33 §7.2)`);
    if (r.testName.length < NAME_MIN || r.testName.length > NAME_MAX) errors.push(`testName must be ${NAME_MIN} to ${NAME_MAX} characters: ${r.testName}`);
  }
  return errors;
}
