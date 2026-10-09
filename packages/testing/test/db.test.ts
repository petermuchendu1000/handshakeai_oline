import { actorClaims, actorContextSchema } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { createDbHarness, dbActors, fixtureIds, hex64 } from '../src/db/index';

describe('@pantheons/testing/db (no database needed for these)', () => {
  test('actors are valid ActorContexts; staff default to aal2 so app.staff_can can pass', () => {
    const ids = fixtureIds();
    const staff = dbActors.staff(ids, ['security_admin']);
    expect(actorContextSchema.safeParse(staff).success).toBe(true);
    expect(actorClaims(staff).aal).toBe('aal2');
    expect(actorContextSchema.safeParse(dbActors.practitioner({ ...ids, practitionerId: crypto.randomUUID() })).success).toBe(true);
    expect(actorContextSchema.safeParse(dbActors.system('iam.expire_grants')).success).toBe(true);
  });

  test('hex64 is deterministic 64-hex', () => {
    expect(hex64('email:a@example.test')).toMatch(/^[0-9a-f]{64}$/);
    expect(hex64('x')).toBe(hex64('x'));
    expect(hex64('x')).not.toBe(hex64('y'));
  });

  test('creating a harness opens no connection until a test runs', async () => {
    const h = createDbHarness({ name: 'testing', databaseUrl: 'postgresql://nobody@127.0.0.1:1/none' });
    expect(h.registry.names()).toEqual([]);
    await h.closeDb();
  });
});
