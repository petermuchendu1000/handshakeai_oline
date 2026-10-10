/**
 * profile.GetRecordHolder (11 §5.2 via 35 R-070) against real Postgres. 19 fails closed without it, so the
 * controls here are the ones 19 depends on: the user id is always answered, the name is the D-69 professional name,
 * the legal name reaches only the holder, and every row carries the `prc_…` Record reference that 19 renders when
 * there is no name (C15, PRF-6).
 */
import { GetRecordHolder } from '@pantheons/contracts/profile';
import { formatTypedId } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import { harness, practitioner, staff, system } from './fixtures';

afterAll(async () => {
  await harness.closeDb();
});

const { withRollback } = harness;

describe('profile.GetRecordHolder: the Practice Record masthead and signed payloads', () => {
  test('answers the user id and the Record reference for the system caller', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      const r = await h.query(GetRecordHolder, system(), { practitionerIds: [p.practitionerId] });
      expect(r.ok).toBe(true);
      expect(r.ok && r.value).toEqual([
        { practitionerId: p.practitionerId, userId: p.userId, verifiedName: null, recordRef: formatTypedId('prc', p.practitionerId) },
      ]);
    });
  });

  test('the name is the D-69 professional name once the holder sets one', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      await h.sql('writer_profile', `update profile.practitioners set professional_name = 'Sample Practitioner' where id = $1`, [p.practitionerId]);
      const asSystem = await h.query(GetRecordHolder, system(), { practitionerIds: [p.practitionerId] });
      expect(asSystem.ok && asSystem.value[0]?.verifiedName).toBe('Sample Practitioner');
      const asHolder = await h.query(GetRecordHolder, p.actor, { practitionerIds: [p.practitionerId] });
      expect(asHolder.ok && asHolder.value[0]?.verifiedName).toBe('Sample Practitioner');
    });
  });

  test('the legal name reaches the holder and nobody else (PRF-6: staff use the audited RevealPii path)', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      await h.sql('writer_profile', `update profile.practitioner_identities set legal_name = 'Sample Legal Name' where practitioner_id = $1`, [p.practitionerId]);
      const asHolder = await h.query(GetRecordHolder, p.actor, { practitionerIds: [p.practitionerId] });
      expect(asHolder.ok && asHolder.value[0]?.verifiedName).toBe('Sample Legal Name');
      const s = await staff(h, ['verification_officer']);
      const asStaff = await h.query(GetRecordHolder, s.actor, { practitionerIds: [p.practitionerId] });
      // Staff see the row (profiles:read_masked) but never the legal name through this query.
      expect(asStaff.ok ? (asStaff.value[0]?.verifiedName ?? null) : null).not.toBe('Sample Legal Name');
    });
  });

  test('a practitioner never reads another holder: the request is narrowed to their own id', async () => {
    await withRollback(async (h) => {
      const a = await practitioner(h);
      const b = await practitioner(h);
      const r = await h.query(GetRecordHolder, a.actor, { practitionerIds: [a.practitionerId, b.practitionerId] });
      expect(r.ok && r.value.map((x) => x.practitionerId)).toEqual([a.practitionerId]);
    });
  });

  test('a lab member is refused outright', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      const r = await h.query(GetRecordHolder, { ...p.actor, kind: 'lab_member', practitionerId: undefined, labOrgId: crypto.randomUUID() } as never, {
        practitionerIds: [p.practitionerId],
      });
      expect(r.ok).toBe(false);
    });
  });
});
