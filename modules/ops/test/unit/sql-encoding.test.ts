/**
 * Two source-level guards over ops's SQL layer. Both defects they catch are invisible to the type checker and
 * only surface when the code path actually runs, which is why they were shipped.
 *
 * 1. **jsonb is never pre-stringified.** postgres.js resolves a parameter's type from the statement (the `::jsonb`
 *    cast, or the target column when there is no cast) and encodes the value itself. A `JSON.stringify` first lands
 *    a JSON *string*: measured against the local database, `select $1::jsonb` with a stringified object answers
 *    `jsonb_typeof = 'string'`, so `ck_proposed_actions__preview_checklist`
 *    (`jsonb_typeof(preview_checklist) = 'object'`) rejects the row and `ops.ProposeRestriction` cannot store the
 *    C4 preview checklist a human reviews before a restriction is imposed. The same object passed raw answers
 *    `'object'`.
 *
 * 2. **Row locks only on a writer handle.** `select … for update` needs the UPDATE privilege. The actor base roles
 *    (`anon`, `authenticated`, `app_system`) hold it on almost no application table, so a lock taken on `ctx.tx`
 *    raises SQLSTATE 42501 `permission denied` — for system actors too — and the command answers a 500 with a raw
 *    driver error. Locks belong inside `ctx.asWriter`.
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

  test('updateProposal passes preview_checklist straight through', () => {
    const code = stripComments(readFileSync(join(srcDir, 'infra', 'cases-repo.ts'), 'utf8'));
    expect(code).toMatch(/preview_checklist'\s*\?\s*`\$\{k\} = \$\$\{i \+ 3\}::jsonb`/);
    expect(code).not.toMatch(/JSON\.stringify\(set\[/);
  });
});

describe('select … for update is only ever taken on a writer handle', () => {
  test('no locking helper is called with ctx.tx', () => {
    // A helper whose signature has no `lock`/`forUpdate` flag locks on every call, so the handle it is given is
    // the whole decision; one that has the flag must not be asked for the lock on a read handle.
    const helpers = new Map<string, { unconditional: boolean }>();
    for (const file of sourceFiles(srcDir)) {
      for (const fn of functions(readFileSync(file, 'utf8'))) {
        if (!/for\s+update/i.test(fn)) continue;
        const name = /function\s+(\w+)\s*\(/.exec(fn);
        const params = /function\s+\w+\s*\(([\s\S]*?)\)\s*:/.exec(fn);
        if (name?.[1]) helpers.set(name[1], { unconditional: !/\b(lock|forUpdate)\b/.test(params?.[1] ?? '') });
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

describe('an idempotency scope is formatted, never a bare id', () => {
  test('ops claims no idempotency key of its own, so it formats no scope', () => {
    // `ck_idempotency_keys__scope` accepts only `user:<uuid>`, `api_key:<uuid>` or `system`. A bare uuid, the word
    // `anonymous`, and a system actor's job name all fail it, aborting the transaction so the caller saw
    // `OPS.INTERNAL {"sqlstate":"25P02"}` instead of the constraint — and ops had its own copy of that bug
    // because it had its own copy of the rule.
    //
    // Since ADR-0042 the kernel claims a declared `idempotencyKey` around the whole command (26 §4.9 item 3), so
    // `onceForKey` is a pass-through and ops neither claims nor scopes. This asserts the stronger property the
    // old test was reaching for: not "ops uses the right formatter" but "ops does not format one at all", which
    // is the only version of the rule that cannot drift out of step with 26's.
    const code = stripComments(readFileSync(join(srcDir, 'commands', 'support.ts'), 'utf8'));
    expect(code).not.toMatch(/ctx\.actor\.userId \?\? ctx\.actor\.job/);
    expect(code).not.toMatch(/claim_idempotency_key|complete_idempotency_key/);
    expect(code).not.toMatch(/idempotencyScopeFor/);
  });

  test('no file in ops builds an idempotency scope of its own', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(srcDir)) {
      const code = stripComments(readFileSync(file, 'utf8'));
      if (!/idempotency_key|idempotencyScope/.test(code)) continue;
      // The only permitted producer of a scope value is the kernel helper.
      for (const line of code.split('\n')) {
        if (/\bscope\b\s*=(?!=)/.test(line) && !line.includes('idempotencyScopeFor(')) offenders.push(`${relative(srcDir, file)}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
