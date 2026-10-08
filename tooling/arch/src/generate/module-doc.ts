/**
 * Reads a module document's §5 (commands, queries, events consumed), §6 (permissions), §7 (jobs)
 * and §9 (pages), plus flags and parameters named anywhere in the documents.
 */
import { EVENT_NAME, MODULES, codeTokens, eventNamesInCell, readDoc, section, stripParens, tables, type ModuleSchema } from '../docs.js';

export interface DocCommand {
  name: string;
  kernel: boolean;
  job: boolean;
  consequential: boolean;
  reasonFamily: string | null;
  callsText: string;
  pages: string[];
}

export interface DocQuery {
  name: string;
  pages: string[];
}

export interface DocConsumed {
  type: string;
  handler: string | null;
}

export interface DocJob {
  name: string;
  trigger: string;
  critical: boolean;
}

const PASCAL = /^[A-Z][A-Za-z0-9]*$/;
export const PAGE_ID = /\b[MELWAS]-\d{2}\b/g;

function columnIndex(header: readonly string[], pattern: RegExp): number {
  return header.findIndex((h) => pattern.test(h));
}

/** Names in a first cell: `pay.ApprovePayRun`, `ApprovePayRun`, "`A` / `B`", "`X(…)`". */
export function operationNames(cell: string, schema: ModuleSchema): string[] {
  const names: string[] = [];
  // Struck-through names (`~~\`record.RotateSigningKey\`~~`) are removed operations kept as history.
  for (const token of codeTokens(cell.replace(/~~[\s\S]*?~~/g, ''))) {
    const bare = token.trim().replace(/\(.*$/, '');
    const parts = bare.split('.');
    if (parts.length === 2 && parts[0] === schema && PASCAL.test(parts[1] ?? '')) names.push(`${schema}.${parts[1]}`);
    else if (parts.length === 1 && PASCAL.test(bare)) names.push(`${schema}.${bare}`);
  }
  return [...new Set(names)];
}

function pagesIn(cell: string): string[] {
  return [...new Set([...cell.matchAll(PAGE_ID)].map((m) => m[0]))];
}

const NEGATED_DR = /\b(?:no|not a|without|never a)\s+\**DR\b/i;
/** "DR" as a recorded Decision Record; not "DR chain", "DR id", "DR ref" or a reference to an existing DR. */
const DR_WORD = /\bDR\b(?![-_A-Za-z])(?!\s+(?:chain|id|ID|ids|ref|reference|hash|sequence|row)\b)/;
let seedFamilies: Set<string> | null = null;

/** Reason-code families seeded by 18 (`standing.reason_code_families`, R-112). */
export function reasonCodeFamilies(): Set<string> {
  if (seedFamilies) return seedFamilies;
  const line = readDoc(18)
    .split('\n')
    .find((l) => l.startsWith('Seed (`35` R-112):'));
  const tokens = codeTokens(stripParens(line ?? '')).filter((t) => /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*$/.test(t));
  seedFamilies = new Set(tokens);
  return seedFamilies;
}

/** Consequential when the row says "DR" (and not "no DR"); the family is the first family-shaped token after it. */
export function decisionInfo(rowText: string): { consequential: boolean; reasonFamily: string | null } {
  const idx = rowText.search(DR_WORD);
  if (idx < 0) return { consequential: false, reasonFamily: null };
  const withoutNegations = rowText.replace(new RegExp(NEGATED_DR.source, 'gi'), '');
  if (!DR_WORD.test(withoutNegations)) return { consequential: false, reasonFamily: null };
  const at = withoutNegations.search(DR_WORD);
  const window = withoutNegations.slice(at, at + 90);
  // Notations the documents use: "DR [`PAY-ADJ`]", "DR `ACCESS/grant`", "(`TERMS-CHANGE/publish`", "family `CRED-VERIFY`".
  const candidates = [
    ...[...window.matchAll(/\[`?([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)`?(?:\/[a-z_<>]+)?\]/g)].map((m) => ({ at: m.index, t: m[1] ?? '' })),
    ...[...window.matchAll(/`([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)\/[a-z_<>]+`/g)].map((m) => ({ at: m.index, t: m[1] ?? '' })),
    ...[...window.matchAll(/family `([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)`/g)].map((m) => ({ at: m.index, t: m[1] ?? '' })),
  ]
    .sort((a, b) => a.at - b.at)
    .map((c) => c.t);
  const seeded = reasonCodeFamilies();
  const family = candidates.find((t) => seeded.has(t)) ?? candidates[0] ?? null;
  return { consequential: true, reasonFamily: family };
}

export function readCommands(no: number, schema: ModuleSchema): DocCommand[] {
  const out = new Map<string, DocCommand>();
  for (const table of tables(section(readDoc(no), /^### 5\.1 /))) {
    if (!/^Command/i.test(table.header[0] ?? '')) continue;
    const pagesCol = columnIndex(table.header, /^Pages?/i);
    const effectsCol = columnIndex(table.header, /^Effects/i);
    for (const row of table.rows) {
      const first = row[0] ?? '';
      const rest = row.slice(1).join(' | ');
      // Consequential = the Effects column records a DR (00 §12.1); other columns mention DRs as inputs.
      const { consequential, reasonFamily } = decisionInfo(effectsCol >= 0 ? row[effectsCol] ?? '' : rest);
      for (const name of operationNames(first, schema)) {
        if (out.has(name)) continue;
        out.set(name, {
          name,
          kernel: /\(kernel\)|kernel command/i.test(first),
          job: /\(job\)/i.test(first),
          consequential,
          reasonFamily,
          callsText: rest,
          pages: pagesCol >= 0 ? pagesIn(row[pagesCol] ?? '') : [],
        });
      }
    }
  }
  return [...out.values()];
}

export function readQueries(no: number, schema: ModuleSchema): DocQuery[] {
  const out = new Map<string, DocQuery>();
  for (const table of tables(section(readDoc(no), /^### 5\.2 /))) {
    if (!/^Query/i.test(table.header[0] ?? '')) continue;
    const pagesCol = columnIndex(table.header, /^Pages?/i);
    for (const row of table.rows) {
      for (const name of operationNames(row[0] ?? '', schema)) {
        if (!out.has(name)) out.set(name, { name, pages: pagesCol >= 0 ? pagesIn(row[pagesCol] ?? '') : [] });
      }
    }
  }
  return [...out.values()];
}

export function readConsumed(no: number): DocConsumed[] {
  const out = new Map<string, DocConsumed>();
  for (const table of tables(section(readDoc(no), /^### 5\.4 /))) {
    if (!/^Event/i.test(table.header[0] ?? '')) continue;
    const handlerCol = columnIndex(table.header, /^Handler/i);
    for (const row of table.rows) {
      const handlerCell = handlerCol >= 0 ? row[handlerCol] ?? '' : '';
      const handler = codeTokens(handlerCell)[0] ?? null;
      for (const type of eventNamesInCell(row[0] ?? '')) if (!out.has(type)) out.set(type, { type, handler });
    }
  }
  return [...out.values()];
}

export function readJobs(no: number): DocJob[] {
  const out = new Map<string, DocJob>();
  for (const table of tables(section(readDoc(no), /^## 7\. /))) {
    if (!/^Job/i.test(table.header[0] ?? '')) continue;
    for (const row of table.rows) {
      const first = row[0] ?? '';
      const names = codeTokens(first).map((t) => t.trim()).filter((t) => /^[a-z_]+\.[a-z0-9_]+$/.test(t) || /^[A-Z][A-Za-z]+Workflow$/.test(t));
      for (const name of names) {
        if (!out.has(name)) out.set(name, { name, trigger: stripParens(row[1] ?? '').replace(/\s+/g, ' ').trim(), critical: /critical|★/i.test(first) });
      }
    }
  }
  return [...out.values()];
}

export function readPages(no: number): { primary: string[]; contributes: string[] } {
  const primary = new Set<string>();
  const contributes = new Set<string>();
  for (const table of tables(section(readDoc(no), /^## 9\. /))) {
    const roleCol = columnIndex(table.header, /role/i);
    for (const row of table.rows) {
      const ids = pagesIn(row[0] ?? '');
      const role = roleCol >= 0 ? row[roleCol] ?? '' : '';
      for (const id of ids) (/primary/i.test(role) ? primary : contributes).add(id);
    }
  }
  for (const id of primary) contributes.delete(id);
  return { primary: [...primary].sort(), contributes: [...contributes].sort() };
}

const PERMISSION = /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/;

export function readPermissions(no: number): string[] {
  const lines = readDoc(no).split('\n');
  const found = new Set<string>();
  lines.forEach((line, i) => {
    if (!/permissions introduced|new staff permissions|permissions added by this module/i.test(line)) return;
    for (let j = i; j < lines.length; j += 1) {
      const l = lines[j] ?? '';
      if (j > i && /^#{1,6} /.test(l)) break;
      for (const t of codeTokens(l)) if (PERMISSION.test(t.trim())) found.add(t.trim());
    }
  });
  return [...found].sort();
}

const FLAG_CONTEXT = [
  /(?:feature flag|kill switch|flag)\s+`([a-z_]+\.[a-z_]+)`/gi,
  /`([a-z_]+\.[a-z_]+)`\s+(?:flag|kill switch|feature flag)\b/gi,
  /\bflag\s+`([a-z_]+\.[a-z_]+)`/gi,
];

/** Flags named as flags anywhere in the architecture documents, keyed by owner schema. */
export function readFlags(): Map<ModuleSchema, Map<string, 'release' | 'kill_switch' | 'experiment' | 'ops' | null>> {
  const out = new Map<ModuleSchema, Map<string, 'release' | 'kill_switch' | 'experiment' | 'ops' | null>>();
  const add = (key: string, kind: 'release' | 'kill_switch' | 'experiment' | 'ops' | null): void => {
    const owner = MODULES.find((m) => key.startsWith(`${m.schema}.`))?.schema;
    if (!owner) return;
    const map = out.get(owner) ?? new Map();
    if (!map.has(key) || (map.get(key) === null && kind !== null)) map.set(key, kind);
    out.set(owner, map);
  };
  const docs = [...MODULES.map((m) => readDoc(m.no)), readDoc('33_observability_testing_devops.md'), readDoc('31_audit_ledger_events_jobs.md')];
  for (const text of docs) {
    for (const pattern of FLAG_CONTEXT) for (const m of text.matchAll(pattern)) add(m[1] ?? '', null);
  }
  const obs = readDoc('33_observability_testing_devops.md');
  for (const table of tables(section(obs, /^### 12\.1 /))) {
    if (!/^Flag/.test(table.header[0] ?? '')) continue;
    for (const row of table.rows) for (const t of codeTokens(row[0] ?? '')) add(t, 'kill_switch');
  }
  for (const m of section(obs, /^### 12\.2 /).join('\n').matchAll(/'([a-z_]+\.[a-z_]+)':\s*\{\s*kind:\s*'(release|kill_switch|experiment|ops)'/g)) {
    add(m[1] ?? '', m[2] as 'release');
  }
  return out;
}

const PARAM_TOKEN = /`((?:C(?:[1-9]|1[0-9]|2[0-2])|[a-z]+)\.[a-z0-9_.]*[a-z0-9_])`/g;
const PARAM_CONTEXT = /parameter|getParameter|N value/i;

/**
 * Parameter keys: every `C<n>.<name>` token, and `<schema>.<name>` tokens that sit in a parameter
 * context (the same table row or paragraph mentions "parameter", or a "Parameters" section).
 */
/** `<schema>.<table>` names from every `#### <schema>.<table>` heading, so tables are never read as parameters. */
export function tableNames(): Set<string> {
  const names = new Set<string>();
  for (const m of MODULES) {
    for (const line of readDoc(m.no).split('\n')) {
      if (!/^#### /.test(line)) continue;
      for (const t of line.matchAll(/\b([a-z]+\.[a-z0-9_]+)\b/g)) names.add(t[1] ?? '');
    }
  }
  return names;
}

export function readParameterTokens(text: string, exclude: ReadonlySet<string>): Set<string> {
  const found = new Set<string>();
  const lines = text.split('\n');
  let inParamSection = false;
  for (const line of lines) {
    if (/^#{1,6} /.test(line)) inParamSection = /parameter/i.test(line);
    const context = inParamSection || PARAM_CONTEXT.test(line);
    for (const m of line.matchAll(PARAM_TOKEN)) {
      const key = m[1] ?? '';
      if (/^C\d+\./.test(key)) {
        found.add(key);
        continue;
      }
      if (!context || exclude.has(key) || EVENT_NAME.test(key)) continue;
      const schema = key.split('.')[0] ?? '';
      if (!MODULES.some((mod) => mod.schema === schema)) continue;
      if (!/^[a-z]+\.[a-z0-9_]+$/.test(key)) continue;
      found.add(key);
    }
  }
  return found;
}
