/**
 * `pnpm db:lint` — migration lint and the expand-only classifier (33 §6.2, §6.3).
 *
 *   node tooling/ops/src/db-lint.ts [--classify] [file.sql ...]
 *
 * With no files it reads every migration in `supabase/migrations`. The production gate calls it as
 * `pnpm run db:lint --classify` with no files (`deploy-production.yml` §5.4 "Migration safety"), and refuses
 * to deploy when it is absent, so this script existing is itself a release gate.
 *
 * **Rules implemented here.** Each reports as `<file>: <RULE>: <message>`:
 *
 *   MIG-NAME             `YYYYMMDDHHMMSS_<schema>_<description>.sql`, and `<schema>` equals the header's `module:`.
 *   MIG-HEADER           `module:` and `forward-fix:` present; `class:` one of expand | contract | data | reference
 *                        (33 §6.2 "Header"); a `contract` file also carries `contract-after:`.
 *   MIG-CLASS            A file whose statements drop, rename, or narrow must be `class: contract`. Dropping a
 *                        policy that the same file recreates is a replacement, not a removal, and stays expand.
 *   MIG-NO-SERVICE-ROLE  No grant to `service_role` (33 §6.2 "Privileges").
 *
 * **Rules 33 §6.3 also specifies, not implemented.** They need the Postgres parser output rather than statement
 * text, and a regex standing in for a security rule is worse than a named gap: MIG-RLS, MIG-POLICY-NAME,
 * MIG-APPEND-ONLY (cross-migration), MIG-TYPES, MIG-PK, MIG-DEFINER, MIG-PII, MIG-TENANT, and the Squawk rule set.
 * Adding them is tracked work, not a silent omission — `--classify` does not depend on any of them.
 *
 * **The baseline.** `db-lint-baseline.tsv` grandfathers violations in migrations already on `main`, which 33 §6.2
 * ("Immutable once merged") forbids editing. A baselined line needs a reason; anything new fails.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const BASELINE = join(import.meta.dirname, '../db-lint-baseline.tsv');

/** 33 §6.2 "Header". `forward-fix` is a field of its own, never a class — two migrations once used it as one. */
const CLASSES = ['expand', 'contract', 'data', 'reference'] as const;
type MigrationClass = (typeof CLASSES)[number];

const NAME = /^(\d{14})_([a-z][a-z0-9]*)_([a-z0-9_]+)\.sql$/;

export type Violation = { readonly file: string; readonly rule: string; readonly message: string };

export type Header = {
  readonly module: string | null;
  readonly class: string | null;
  readonly contractAfter: string | null;
  readonly forwardFix: string | null;
};

/**
 * Header fields are `-- <key>: <value>` at the start of a line; a value may wrap onto further `--` lines, which
 * carry no key and are ignored. Only the leading comment block is read, so prose further down cannot set a field.
 */
export function parseHeader(sql: string): Header {
  const out: Record<string, string> = {};
  for (const line of sql.split('\n')) {
    if (!line.startsWith('--')) break;
    const m = /^--\s*([a-z-]+):\s*(.*)$/.exec(line);
    if (m && m[1] !== undefined && out[m[1]] === undefined) out[m[1]] = (m[2] ?? '').trim();
  }
  return {
    module: out['module'] ?? null,
    class: out['class'] ?? null,
    contractAfter: out['contract-after'] ?? null,
    forwardFix: out['forward-fix'] ?? null,
  };
}

/** Comments and single-quoted strings are stripped, so prose and trigger names cannot look like statements. */
export function statements(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/\$\$[\s\S]*?\$\$/g, ' $$body$$ ')
    .toLowerCase();
}

/**
 * The statement shapes 33 §6.2 puts under `contract`: "Drops, renames by copy-and-drop, `set not null` after
 * backfill, removal of old policies". `drop not null` is the opposite — it widens — and stays expand. `truncate`
 * is matched only at the start of a statement, because `forbid_mutation_truncate before truncate on …` is a
 * trigger on 45 migrations and is not a truncation.
 */
export function narrowingStatements(code: string): string[] {
  const found: string[] = [];
  const simple: ReadonlyArray<readonly [string, RegExp]> = [
    ['drop table', /\bdrop\s+table\b/],
    ['drop column', /\bdrop\s+column\b/],
    ['rename to', /\brename\s+to\b/],
    ['rename column', /\brename\s+column\b/],
    ['set not null', /\bset\s+not\s+null\b/],
    ['truncate', /(^|;)\s*truncate\b/],
  ];
  for (const [label, re] of simple) if (re.test(code)) found.push(label);

  // A policy dropped and recreated in the same file is a replacement; one only dropped is a removal.
  const dropped = [...code.matchAll(/\bdrop\s+policy\s+(?:if\s+exists\s+)?([a-z0-9_]+)/g)].map((m) => m[1]);
  const created = new Set([...code.matchAll(/\bcreate\s+policy\s+([a-z0-9_]+)/g)].map((m) => m[1]));
  for (const name of dropped) if (name !== undefined && !created.has(name)) found.push(`drop policy ${name}`);
  return found;
}

function loadBaseline(): Set<string> {
  let text: string;
  try {
    text = readFileSync(BASELINE, 'utf8');
  } catch {
    return new Set();
  }
  const keys = new Set<string>();
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    const [file, rule, detail] = line.split('\t');
    // A baselined line without a reason is not baselined: the reason is the point of the file.
    if (file && rule && detail && detail.trim() !== '') keys.add(`${file}\t${rule}\t${detail.trim()}`);
  }
  return keys;
}

/**
 * The one message both modes use for a missing or invalid `class:`, so a baseline line written for the lint also
 * exempts the classifier. The two read the same defect, and the four merged migrations that carry it cannot be
 * corrected (33 §6.2 "Immutable once merged"), so a first deploy — whose diff is against the empty tree and
 * therefore covers every migration — depends on one exemption covering both.
 */
function classMessage(header: Header): string | null {
  if (header.class === null) return `no "-- class:" line; one of ${CLASSES.join(' | ')} (33 §6.2)`;
  if (!(CLASSES as readonly string[]).includes(header.class)) {
    return `class "${header.class}" is not one of ${CLASSES.join(' | ')} (33 §6.2)`;
  }
  return null;
}

export function lintFile(file: string, sql: string): Violation[] {
  const found: Violation[] = [];
  const name = basename(file);
  const header = parseHeader(sql);
  const code = statements(sql);
  const v = (rule: string, message: string): void => void found.push({ file: name, rule, message });

  const matched = NAME.exec(name);
  // The module is the first word of the field: three migrations add a parenthetical note after it
  // ("standing (reference data for 16 Quality)"), which says who the reference rows are for and is not a
  // second module. Comparing the whole field would read that prose as the schema name.
  const declaredModule = header.module === null ? null : (/^[a-z][a-z0-9]*/.exec(header.module)?.[0] ?? '');
  if (!matched) {
    v('MIG-NAME', 'name is not YYYYMMDDHHMMSS_<schema>_<description>.sql (00 §6)');
  } else if (declaredModule !== null && matched[2] !== declaredModule) {
    v('MIG-NAME', `file names schema "${String(matched[2])}" but the header declares module "${declaredModule}"`);
  }

  if (header.module === null) v('MIG-HEADER', 'no "-- module:" line (33 §6.2)');
  if (header.forwardFix === null) v('MIG-HEADER', 'no "-- forward-fix:" line; there are no down migrations (33 §6.2)');
  const badClass = classMessage(header);
  if (badClass !== null) {
    v('MIG-HEADER', badClass);
  } else if (header.class === 'contract' && header.contractAfter === null) {
    v('MIG-HEADER', 'a contract migration needs "-- contract-after: <release sha>" (33 §6.2)');
  }

  const narrowing = narrowingStatements(code);
  if (narrowing.length > 0 && header.class !== 'contract') {
    for (const statement of narrowing) {
      v('MIG-CLASS', `${statement} needs "-- class: contract" (33 §6.2 Contract), not "${header.class ?? 'none'}"`);
    }
  }

  if (/\bto\s+(?:[a-z_,\s]*\b)?service_role\b/.test(code)) {
    v('MIG-NO-SERVICE-ROLE', 'no privilege may be granted to service_role (33 §6.2 Privileges)');
  }
  return found;
}

/**
 * `--classify`: the production gate (33 §5.4). Every migration it is given must be classified, and must not be
 * `contract` — expand-only. A `contract` release is allowed by 33 §6.2 only once its `contract-after` release has
 * been in production for `platform.contract_min_days`, with no reader left, which this script cannot see; so it
 * refuses and names the precondition rather than guessing.
 */
export function classifyFile(file: string, sql: string): Violation[] {
  const name = basename(file);
  const header = parseHeader(sql);
  const badClass = classMessage(header);
  if (badClass !== null) return [{ file: name, rule: 'MIG-HEADER', message: badClass }];
  if (header.class === 'contract') {
    return [
      {
        file: name,
        rule: 'MIG-CLASS',
        message:
          'classified contract; the production gate is expand-only. Deploy it only after its contract-after release ' +
          'has been in production for platform.contract_min_days with no reader left (33 §6.2 Contract).',
      },
    ];
  }
  return [];
}

function migrationFiles(args: readonly string[]): string[] {
  const given = args.filter((a) => a.endsWith('.sql'));
  if (given.length > 0) return given.map((p) => resolve(ROOT, p));
  return readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => join(MIGRATIONS, f));
}

function main(argv: readonly string[]): number {
  const classify = argv.includes('--classify');
  const files = migrationFiles(argv);
  const baseline = loadBaseline();
  const violations: Violation[] = [];
  let baselined = 0;

  for (const file of files) {
    const sql = readFileSync(file, 'utf8');
    for (const violation of classify ? classifyFile(file, sql) : lintFile(file, sql)) {
      if (baseline.has(`${violation.file}\t${violation.rule}\t${violation.message}`)) baselined += 1;
      else violations.push(violation);
    }
  }

  const mode = classify ? 'classify' : 'lint';
  if (violations.length === 0) {
    const note = baselined > 0 ? `, ${String(baselined)} baselined` : '';
    console.log(`db:lint ${mode}: ${String(files.length)} migration(s) clean${note}`);
    return 0;
  }
  for (const { file, rule, message } of violations) console.error(`${file}: ${rule}: ${message}`);
  console.error(`db:lint ${mode}: ${String(violations.length)} violation(s) in ${String(files.length)} migration(s)`);
  return 1;
}

if (import.meta.filename === process.argv[1]) process.exit(main(process.argv.slice(2)));
