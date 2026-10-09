#!/usr/bin/env node
// @ts-check
/**
 * `pantheons-db-lock <command…>`: runs the command while holding the shared database lock (/tmp/supabase-db.lock,
 * 37 §13), so a `supabase db reset` by another agent cannot cut an integration run in half. DATABASE_URL defaults to
 * the local stack. Re-entrant: inside a run that already holds the lock (PANTHEONS_DB_LOCK=held, set here) the
 * command runs directly, so `pantheons-db-lock pnpm -r test:int` does not deadlock on nested scripts. If you take
 * the lock yourself with flock(1), export PANTHEONS_DB_LOCK=held for the same reason.
 *
 *   "test:int": "pantheons-db-lock vitest run --config vitest.int.config.js"
 */
import { spawnSync } from 'node:child_process';

const LOCK = '/tmp/supabase-db.lock';
const args = process.argv.slice(2);
if (args.length === 0) {
  process.stderr.write('usage: pantheons-db-lock <command> [args…]\n');
  process.exit(2);
}
const env = { ...process.env, DATABASE_URL: process.env['DATABASE_URL'] ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' };
const held = process.env['PANTHEONS_DB_LOCK'] === 'held';
const [command, ...rest] = held ? args : ['flock', LOCK, ...args];
const result = spawnSync(/** @type {string} */ (command), rest, { stdio: 'inherit', env: { ...env, PANTHEONS_DB_LOCK: 'held' } });
if (result.error) {
  process.stderr.write(`pantheons-db-lock: ${result.error.message}\n`);
  process.exit(1);
}
process.exit(result.status ?? 1);
