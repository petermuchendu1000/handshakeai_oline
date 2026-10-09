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
