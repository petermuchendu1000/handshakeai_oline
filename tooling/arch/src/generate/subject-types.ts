/**
 * Decision Record subject types as data, for check 9: what the modules pass against what the ledger accepts.
 *
 * `standing.decision_subject_types` (migration `20261010510000_standing_decision_subject_type_registry.sql`) is
 * the registry `standing.decision_records.subject_type` has a foreign key to. A module that records a DR against a
 * subject nobody registered used to break only at run time, with a check-constraint name instead of a cause, which
 * is how 68 missing subject types went unnoticed. This reads both sides straight from the repository so the
 * module-graph check fails first.
 */
import { readFileSync } from 'node:fs';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MODULES, REPO_ROOT } from '../docs.js';

const MIGRATIONS = join(REPO_ROOT, 'supabase/migrations');
const SUBJECT_LITERAL = /subject:\s*\{\s*type:\s*'([a-z][a-z0-9_]*)'/g;

/** Every `code` the migrations insert into `standing.decision_subject_types`. */
export function registeredSubjectTypes(): Set<string> {
  const out = new Set<string>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'))) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    if (!sql.includes('standing.decision_subject_types')) continue;
    const insert = sql.indexOf('insert into standing.decision_subject_types');
    if (insert < 0) continue;
    for (const m of sql.slice(insert).matchAll(/^\s*\('([a-z][a-z0-9_]*)'\s*,/gm)) out.add(m[1] as string);
  }
  return out;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (entry.endsWith('.ts')) out.push(path);
  }
  return out;
}

/** Every `subject: { type: '…' }` literal a module's source passes, by module schema. */
export function usedSubjectTypes(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of MODULES) {
    const dir = join(REPO_ROOT, `modules/${m.schema}/src`);
    const found = new Set<string>();
    for (const file of sourceFiles(dir)) {
      for (const hit of readFileSync(file, 'utf8').matchAll(SUBJECT_LITERAL)) found.add(hit[1] as string);
    }
    if (found.size > 0) out.set(m.schema, found);
  }
  return out;
}
