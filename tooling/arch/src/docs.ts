/**
 * Markdown helpers for reading the architecture documents (docs/architecture) as data.
 * Pure string functions: no I/O except readDoc/readBlueprint.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const ARCH_DIR = join(REPO_ROOT, 'docs/architecture');

/** The 17 module schemas in module-number order (03 §1). */
export const MODULES = [
  { no: 10, schema: 'iam' },
  { no: 11, schema: 'profile' },
  { no: 12, schema: 'vetting' },
  { no: 13, schema: 'labs' },
  { no: 14, schema: 'staffing' },
  { no: 15, schema: 'work' },
  { no: 16, schema: 'quality' },
  { no: 17, schema: 'pay' },
  { no: 18, schema: 'standing' },
  { no: 19, schema: 'record' },
  { no: 20, schema: 'ledger' },
  { no: 21, schema: 'delivery' },
  { no: 22, schema: 'comms' },
  { no: 23, schema: 'content' },
  { no: 24, schema: 'support' },
  { no: 25, schema: 'ops' },
  { no: 26, schema: 'platform' },
] as const;

export type ModuleSchema = (typeof MODULES)[number]['schema'];
export const SCHEMA_BY_NO: ReadonlyMap<number, ModuleSchema> = new Map(MODULES.map((m) => [m.no, m.schema]));

export function moduleDocPath(no: number): string {
  const file = readdirSync(ARCH_DIR).find((f) => f.startsWith(`${no}_`) && f.endsWith('.md'));
  if (!file) throw new Error(`No architecture document for module ${no}`);
  return join(ARCH_DIR, file);
}

export function readDoc(nameOrNo: string | number): string {
  const path = typeof nameOrNo === 'number' ? moduleDocPath(nameOrNo) : join(ARCH_DIR, nameOrNo);
  return readFileSync(path, 'utf8');
}

export function readRepoFile(relative: string): string {
  return readFileSync(join(REPO_ROOT, relative), 'utf8');
}

/**
 * Lines of the section whose heading matches `heading`, up to the next heading of the same or a
 * higher level. The heading line itself is excluded.
 */
export function section(text: string, heading: RegExp): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^#{1,6} /.test(l) && heading.test(l));
  if (start < 0) return [];
  const level = /^(#+)/.exec(lines[start] ?? '')?.[1]?.length ?? 1;
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const m = /^(#+) /.exec(line);
    if (m && (m[1]?.length ?? 0) <= level) break;
    out.push(line);
  }
  return out;
}

/** Splits one markdown table row into trimmed cells; `\|` is an escaped pipe. */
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

export interface Table {
  header: string[];
  rows: string[][];
}

/** All tables in the given lines (a table is a header row, a separator row and data rows). */
export function tables(lines: readonly string[]): Table[] {
  const out: Table[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const next = lines[i + 1] ?? '';
    if (line.trim().startsWith('|') && /^\s*\|?\s*:?-{3,}/.test(next)) {
      const header = splitRow(line);
      const rows: string[][] = [];
      let j = i + 2;
      for (; j < lines.length && (lines[j] ?? '').trim().startsWith('|'); j += 1) rows.push(splitRow(lines[j] ?? ''));
      out.push({ header, rows });
      i = j - 1;
    }
  }
  return out;
}

/** Backtick-quoted tokens of a cell, in order. */
export function codeTokens(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
}

/** Removes parenthetical text (balanced, one level of nesting is enough for these documents). */
export function stripParens(cell: string): string {
  let out = '';
  let depth = 0;
  for (const ch of cell) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
  }
  return out;
}

/** Splits on a separator at nesting depth 0 for (), {}, [] and outside backticks. */
export function splitTopLevel(text: string, separator: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inCode = false;
  let current = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (ch === '`') inCode = !inCode;
    if (!inCode && (ch === '(' || ch === '{' || ch === '[')) depth += 1;
    if (!inCode && (ch === ')' || ch === '}' || ch === ']')) depth = Math.max(0, depth - 1);
    if (!inCode && depth === 0 && text.startsWith(separator, i)) {
      out.push(current);
      current = '';
      i += separator.length - 1;
      continue;
    }
    current += ch;
  }
  out.push(current);
  return out.map((s) => s.trim()).filter((s) => s.length > 0);
}

export const EVENT_NAME = /^[a-z_]+\.[a-z_]+\.[a-z_]+$/;

/**
 * Event names in a cell, expanding the documents' shorthand: "`a.b.c` / `.d` / `e`" means
 * a.b.c, a.b.d and a.b.e. Parenthetical remarks are ignored.
 */
export function eventNamesInCell(cell: string): string[] {
  const names: string[] = [];
  let base: string | null = null;
  for (const token of codeTokens(stripParens(cell))) {
    const t = token.trim();
    if (EVENT_NAME.test(t)) {
      names.push(t);
      base = t.split('.').slice(0, 2).join('.');
    } else if (base && /^\.?[a-z_]+$/.test(t)) {
      names.push(`${base}.${t.replace(/^\./, '')}`);
    }
  }
  return [...new Set(names)];
}
