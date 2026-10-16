import { err, ok, systemActor, type ActorContext } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { PgTransaction, setLocalRoleStatement, sqlOf, transaction, withActor, type Db } from '../src/index';

const U = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55';
const P = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e56';
const C = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e57';
const practitioner: ActorContext = { kind: 'practitioner', userId: U, practitionerId: P, sessionId: C, correlationId: C, locale: 'en', timeZone: 'UTC' };

/** A recording stand-in for postgres.js: tagged-template queries and `unsafe` text, plus begin/rollback. */
function fakeDb(): { db: Db; log: string[]; committed: () => boolean } {
  const log: string[] = [];
  let committed = false;
  const tx = Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => {
      log.push(strings.reduce((acc, s, i) => acc + s + (i < values.length ? `$${i + 1}=${String(values[i])}` : ''), ''));
      return Promise.resolve([]);
    },
    { unsafe: (text: string) => (log.push(text), Promise.resolve([])) },
  );
  const sql = {
    begin: async (fn: (t: typeof tx) => Promise<unknown>) => {
      log.push('begin');
      try {
        const value = await fn(tx);
        committed = true;
        log.push('commit');
        return value;
      } catch (e) {
        log.push('rollback');
        throw e;
      }
    },
  };
  return { db: { sql: sql as never, close: async () => undefined }, log, committed: () => committed };
}

describe('withActor / asWriter (00 §5.2, ADR-0016)', () => {
  test('sets claims, statement timeout and role authenticated, then writer_<schema> and back', async () => {
    const { db, log } = fakeDb();
    await withActor(db, practitioner, async (tx) => {
      expect(tx.role).toBe('authenticated');
      await tx.asWriter('pay', async (w) => {
        expect(w.role).toBe('writer_pay');
        expect(sqlOf(w)).toBe(sqlOf(tx));
      });
    });
    expect(log[0]).toBe('begin');
    expect(log[1]).toContain("set_config('request.jwt.claims'");
    expect(log[1]).toContain('"actor_kind":"practitioner"');
    expect(log[1]).toContain(`"practitioner_id":"${P}"`);
    expect(log[1]).toContain(`"session_id":"${C}"`);
    expect(log[1]).toContain('"aal":null');
    expect(log[2]).toContain('statement_timeout');
    expect(log[2]).toContain('15000');
    expect(log.slice(3, 6)).toEqual(['set local role authenticated', 'set local role writer_pay', 'set local role authenticated']);
  });

  test('the aal claim reaches request.jwt.claims so app.staff_can can require aal2', async () => {
    const { db, log } = fakeDb();
    await withActor(db, { kind: 'staff', userId: U, staffRoles: [], sessionId: C, aal: 'aal2', correlationId: C, locale: 'en', timeZone: 'UTC' }, async () => undefined);
    expect(log[1]).toContain('"aal":"aal2"');
  });

  test('anonymous actors run as anon; system actors as app_system with the 120 s job timeout', async () => {
    const a = fakeDb();
    await withActor(a.db, { kind: 'anonymous', userId: null, correlationId: C, locale: 'en', timeZone: 'UTC' }, async () => undefined);
    expect(a.log).toContain('set local role anon');
    const s = fakeDb();
    await withActor(s.db, systemActor('platform.relay_outbox', C), async () => undefined);
    expect(s.log).toContain('set local role app_system');
    expect(s.log.join('\n')).toContain('120000');
  });

  test('app_retention is unreachable from a session-bound request (30 §4.5)', async () => {
    const { db } = fakeDb();
    await expect(withActor(db, practitioner, (tx) => tx.asRetention(async () => undefined))).rejects.toThrow(/system actors/);
    const sys = fakeDb();
    await withActor(sys.db, systemActor('platform.run_retention', C), (tx) => tx.asRetention(async (r) => expect(r.role).toBe('app_retention')));
  });

  test('only the roles of 00 §5.2 can be interpolated', () => {
    expect(setLocalRoleStatement('writer_iam')).toBe('set local role writer_iam');
    expect(() => setLocalRoleStatement('postgres' as never)).toThrow();
    expect(() => setLocalRoleStatement('writer_billing' as never)).toThrow();
  });

  test('transaction() rolls back on an error Result and commits on ok', async () => {
    const failing = fakeDb();
    const result = await transaction(failing.db, practitioner, async () => err('nope'));
    expect(result).toEqual({ ok: false, error: 'nope' });
    expect(failing.log.at(-1)).toBe('rollback');
    const passing = fakeDb();
    expect(await transaction(passing.db, practitioner, async () => ok(1))).toEqual({ ok: true, value: 1 });
    expect(passing.committed()).toBe(true);
  });

  test('asWriter cannot nest and sqlOf rejects foreign handles', async () => {
    const { db } = fakeDb();
    await expect(withActor(db, practitioner, (tx) => tx.asWriter('pay', (w) => w.asWriter('pay', async () => 1)))).rejects.toThrow(/nested/);
    expect(() => sqlOf({ role: 'anon', actor: practitioner, asWriter: async () => undefined as never })).toThrow();
    expect(PgTransaction).toBeTypeOf('function');
  });
});

/**
 * The role restore must never replace the body's error. It used to: the restore lived in a `finally` that
 * awaited `set local role` even when the body had just aborted the transaction, Postgres answered
 * `25P02 in_failed_sql_transaction`, and a throw inside `finally` replaces the exception in flight. Four of
 * module 18's integration tests reported `STANDING.INTERNAL { sqlstate: 25P02 }` while the real cause
 * (`PLATFORM.DEFINITION_MISSING: SLA-APPEAL`) was only visible in the Postgres server log.
 */
describe('the role restore does not swallow the cause', () => {
  /** A fake whose `unsafe` fails once the transaction is "aborted", the way a real one does. */
  function abortingDb(): { db: Db; log: string[] } {
    const log: string[] = [];
    let aborted = false;
    const tx = Object.assign(
      (strings: TemplateStringsArray) => {
        log.push(strings.join(''));
        return Promise.resolve([]);
      },
      {
        unsafe: (text: string) => {
          log.push(text);
          return aborted
            ? Promise.reject(Object.assign(new Error('current transaction is aborted'), { code: '25P02' }))
            : Promise.resolve([]);
        },
        abort: () => {
          aborted = true;
        },
      },
    );
    const sql = {
      begin: async (fn: (t: typeof tx) => Promise<unknown>) => {
        try {
          return await fn(tx);
        } catch (e) {
          log.push('rollback');
          throw e;
        }
      },
      unsafe: tx.unsafe,
    };
    return { db: { sql: sql as never, close: async () => undefined }, log };
  }

  test('asWriter reports the body error, not the 25P02 the restore raises', async () => {
    const { db, log } = abortingDb();
    const cause = new Error('PLATFORM.DEFINITION_MISSING: SLA-APPEAL');
    await expect(
      withActor(db, practitioner, (tx) =>
        tx.asWriter('standing', async (w) => {
          // What a failing kernel call does: the statement aborts the transaction, then the error propagates.
          (sqlOf(w) as unknown as { abort: () => void }).abort();
          throw cause;
        }),
      ),
    ).rejects.toBe(cause);
    // The restore was still attempted, and its own failure was swallowed rather than thrown.
    expect(log).toContain(setLocalRoleStatement('authenticated'));
    expect(log).toContain('rollback');
  });

  test('a failed restore after a SUCCESSFUL body is still a fault, because the role would leak', async () => {
    const { db } = abortingDb();
    await expect(
      withActor(db, practitioner, (tx) =>
        tx.asWriter('standing', async (w) => {
          (sqlOf(w) as unknown as { abort: () => void }).abort();
          return 'written';
        }),
      ),
    ).rejects.toThrow(/current transaction is aborted/);
  });
});
