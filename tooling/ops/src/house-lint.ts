/**
 * `pnpm house:lint`: the house rules that are mechanical, checked over the whole repository.
 *
 *   node tooling/ops/src/house-lint.ts [file ...]
 *
 * With no files it reads every tracked file under the scanned paths. One rule today:
 *
 *   HOUSE-EM-DASH   No em dash (U+2014) anywhere, in copy, code, comments or docs.
 *
 * WHY A SECOND GATE. `packages/lexicon` already carries the em dash as a banned term, so
 * `pnpm copy:lint` catches one in a message catalogue or a page's content JSON. That covers what
 * the lexicon can see, which is copy held as data. It cannot see a comment, a commit of CSS, a
 * JSX text node, a test fixture or a markdown document, and the rule is not "no em dashes in
 * copy", it is no em dashes. This gate reads bytes, so nothing is out of its reach.
 *
 * THE ONE LEGITIMATE USE, and why it needs no exemption list. A program that has to MATCH the
 * character (the lexicon's own pattern, the W-8BEN PDF's WinAnsi mapper) writes it as the escape
 * `\u2014`, which is not the character and so is not a finding. A gate with no waivers is the
 * point: a house rule with an exceptions file is a default.
 *
 * WHAT IS NOT SCANNED, and why. Each of these is material we did not write or may not edit:
 *
 *   competitor_research/, research_notes/, reports/   Verbatim third-party copy, transcripts and
 *       quoted sources. Editing a quotation to suit our typography falsifies the source, and the
 *       positioning work depends on these reading exactly as published.
 *   design_research/teardowns/, design_research/app_screens/   The same thing in another place:
 *       these quote competitors' own headings, emails and button labels, down to the character.
 *       The blueprint and the design tokens beside them are ours, and are scanned.
 *   supabase/migrations/                              `33` §6.2 "Immutable once merged" forbids
 *       editing a migration that is on `main`. A typographic rule does not outrank that one.
 *
 * Exit 1 on any finding, so it can sit in `pnpm check` and in CI.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../..');

/** U+2014, written as an escape so this file does not fail its own rule. */
const EM_DASH = '\u2014';

/** Scanned: everything that ships, every tool that builds it, our own writing, and the root files. */
const SCANNED = [
  'apps/',
  'packages/',
  'modules/',
  'tooling/',
  'supabase/tests/',
  '.github/',
  'docs/',
  'design_research/blueprint/',
  'design_research/design_tokens/',
] as const;

/** Not scanned. See the header: each is third-party copy, immutable, or a staged sweep. */
const SKIPPED_DIRS = [
  'competitor_research/',
  'research_notes/',
  'reports/',
  'design_research/teardowns/',
  'design_research/app_screens/',
  'supabase/migrations/',
  'node_modules/',
  '.next/',
  'dist/',
  '.enforcement/',
] as const;

/**
 * Binary files. The rule is about text somebody wrote: compressed image bytes contain the three
 * bytes of U+2014 by chance often enough that scanning them only produces false reports.
 */
const SKIPPED_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.ico',
  '.svg',
  '.webp',
  '.avif',
  '.mp4',
  '.webm',
  '.woff',
  '.woff2',
  '.ttf',
  '.pdf',
  '.zip',
  '.lock',
] as const;

export type Finding = { readonly file: string; readonly line: number; readonly text: string };

export function scanned(path: string): boolean {
  if (SKIPPED_EXTENSIONS.some((e) => path.endsWith(e))) return false;
  if (SKIPPED_DIRS.some((d) => path.startsWith(d) || path.includes(`/${d}`))) return false;
  return !path.includes('/') || SCANNED.some((d) => path.startsWith(d));
}

export function findEmDashes(file: string, source: string): Finding[] {
  if (!source.includes(EM_DASH)) return [];
  const out: Finding[] = [];
  source.split('\n').forEach((text, i) => {
    if (text.includes(EM_DASH)) out.push({ file, line: i + 1, text: text.trim() });
  });
  return out;
}

function trackedFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter((p) => p.length > 0 && scanned(p));
}

function main(argv: readonly string[]): number {
  const files = argv.length > 0 ? [...argv] : trackedFiles();
  const findings: Finding[] = [];
  for (const file of files) {
    let source: string;
    try {
      source = readFileSync(resolve(ROOT, file), 'utf8');
    } catch {
      continue; // A deleted or unreadable path is not this gate's business.
    }
    findings.push(...findEmDashes(file, source));
  }
  for (const f of findings) {
    const shown = f.text.length > 120 ? `${f.text.slice(0, 120)}...` : f.text;
    process.stdout.write(`${f.file}:${f.line}: HOUSE-EM-DASH: ${shown}\n`);
  }
  if (findings.length > 0) {
    process.stdout.write(
      `\n${findings.length} em dash${findings.length === 1 ? '' : 'es'} in ${new Set(findings.map((f) => f.file)).size} file(s).\n` +
        'The house rule (CLAUDE.md) bans U+2014 outright. Use a comma, a colon, a semicolon,\n' +
        'brackets or a full stop; for an empty cell use an en dash; and where a program must match\n' +
        'the character itself, write it as the escape \\u2014.\n',
    );
    return 1;
  }
  process.stdout.write(`house:lint: no em dashes in ${files.length} files\n`);
  return 0;
}

if (import.meta.filename === process.argv[1]) process.exit(main(process.argv.slice(2)));
