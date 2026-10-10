/**
 * staffing.GetPanelField (14 §5.2 via 35 R-070) against real Postgres. 19's handler for
 * `staffing.panel_membership.admitted` has only the panel id in the payload and dead-letters without this query, so
 * the controls are: the system caller gets the field, an unknown panel is a clean not-found, and no request actor
 * reaches it.
 */
import { GetPanelField } from '@pantheons/contracts/staffing';
import { dbActors } from '@pantheons/testing/db';
import { afterAll, describe, expect, test } from 'vitest';
import { anon, harness, listedPanel, staff } from './fixtures';

afterAll(async () => {
  await harness.closeDb();
});

const { withRollback } = harness;
const system = dbActors.system('staffing.int_test');

describe('staffing.GetPanelField: the field behind a panel admission (19)', () => {
  test('answers the panel field for the system caller', async () => {
    await withRollback(async (h) => {
      const panel = await listedPanel(h);
      const r = await h.query(GetPanelField, system, { panelId: panel.panelId });
      expect(r.ok && r.value).toEqual({ panelId: panel.panelId, fieldId: panel.fieldId });
    });
  });

  test('an unknown panel is STAFFING.NOT_FOUND, never an empty answer', async () => {
    await withRollback(async (h) => {
      const r = await h.query(GetPanelField, system, { panelId: crypto.randomUUID() });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe('STAFFING.NOT_FOUND');
    });
  });

  test('no request actor reads it: staff and anon are refused', async () => {
    await withRollback(async (h) => {
      const panel = await listedPanel(h);
      const s = await staff(h, ['supply_ops']);
      expect((await h.query(GetPanelField, s.actor, { panelId: panel.panelId })).ok).toBe(false);
      expect((await h.query(GetPanelField, anon(), { panelId: panel.panelId })).ok).toBe(false);
    });
  });
});
