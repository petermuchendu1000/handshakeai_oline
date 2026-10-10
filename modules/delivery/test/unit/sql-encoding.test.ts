/**
 * Two source-level guards over delivery's SQL layer. Both defects they catch are invisible to the type checker and
 * only surface when the code path actually runs, which is why they were shipped.
 *
 * 1. **jsonb is never pre-stringified.** postgres.js resolves a parameter's type from the statement (the `::jsonb`
 *    cast, or the target column when there is no cast) and encodes the value itself, so a `JSON.stringify` first
 *    lands a JSON *string* — rejected where a `jsonb_typeof` check exists, stored corrupt where none does.
 *    Delivery passes its one jsonb patch (`diff_summary`) through `sql.json`, which is the correct form.
 *
 * 2. **Row locks only on a writer handle.** `select … for update` needs the UPDATE privilege. The actor base roles
 *    (`anon`, `authenticated`, `app_system`) hold it on almost no application table, so a lock taken on `ctx.tx`
 *    raises SQLSTATE 42501 `permission denied` — for system actors too — and the command answers a 500 with a raw
 *    driver error. `scheduleById` and `batchById` therefore default to no lock and are asked for one only inside
 *    `ctx.asWriter`.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { describe, expect, test } from 'vitest';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith('.ts') ? [full] : [];
  });
}

/** Comments are stripped so a file that only *explains* the defect does not read as committing it. */
const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

/**
 * Functions, roughly. A repo patch-builder assembles the cast and the parameter array in two adjacent statements,
 * so the unit that has to be consistent is the function, not the statement.
 */
const functions = (code: string) => stripComments(code).split(/^(?=\s*(?:export\s+)?(?:async\s+)?function\s)/m);

describe('jsonb parameters are never pre-stringified', () => {
  test('no function both casts a parameter to jsonb and pre-stringifies one', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(srcDir)) {
      for (const fn of functions(readFileSync(file, 'utf8'))) {
        if (fn.includes('JSON.stringify(') && fn.includes('::jsonb')) offenders.push(relative(srcDir, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  test('every jsonb patch goes through sql.json', () => {
    const code = stripComments(readFileSync(join(srcDir, 'infra', 'repo.ts'), 'utf8'));
    for (const cast of code.match(/[^\n]*::jsonb[^\n]*/g) ?? []) expect(cast).toContain('sql.json(');
  });
});

describe('select … for update is only ever taken on a writer handle', () => {
  test('both row-locking reads default to no lock', () => {
    const code = stripComments(readFileSync(join(srcDir, 'infra', 'repo.ts'), 'utf8'));
    expect(code).toMatch(/scheduleById\(tx: DbTransaction, id: string, forUpdate = false\)/);
    expect(code).toMatch(/batchById\(tx: DbTransaction, id: string, forUpdate = false\)/);
    // Nothing in delivery locks unconditionally any more.
    for (const line of code.split('\n')) if (/for update/i.test(line)) expect(line).toContain("forUpdate ? ' for update' : ''");
  });

  test('no locking helper is called with ctx.tx', () => {
    // A helper whose signature has no `lock`/`forUpdate` flag locks on every call, so the handle it is given is
    // the whole decision; one that has the flag must not be asked for the lock on a read handle.
    const helpers = new Map<string, { unconditional: boolean }>();
    for (const file of sourceFiles(srcDir)) {
      for (const fn of functions(readFileSync(file, 'utf8'))) {
        if (!/for\s+update/i.test(fn)) continue;
        const name = /function\s+(\w+)\s*\(/.exec(fn);
        const params = /function\s+\w+\s*\(([\s\S]*?)\)\s*:/.exec(fn);
        if (name) helpers.set(name[1], { unconditional: params === null || !/\b(lock|forUpdate)\b/.test(params[1]) });
      }
    }
    const offenders: string[] = [];
    for (const file of sourceFiles(srcDir)) {
      stripComments(readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(export\s+)?(async\s+)?function\s/.test(line)) return;
          for (const [name, helper] of helpers) {
            const call = new RegExp(`\\b${name}\\s*\\(\\s*([A-Za-z_.]+)([^)]*)\\)`).exec(line);
            if (!call || call[1] !== 'ctx.tx') continue;
            if (helper.unconditional || /\btrue\b|forUpdate:\s*true/.test(call[2] ?? '')) {
              offenders.push(`${relative(srcDir, file)}:${i + 1} ${name}(ctx.tx…)`);
            }
          }
        });
    }
    expect(offenders).toEqual([]);
  });
});
