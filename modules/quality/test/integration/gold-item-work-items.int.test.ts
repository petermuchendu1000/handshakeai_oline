/**
 * quality.ListGoldItemWorkItems (16 §5.2 via `35` R-070) against real Postgres.
 *
 * Why this query exists: `quality.gold_item.retired` carries `gold_item_id, reason, decision_record_id`
 * (16 §5.3) and 15's `RefreshGoldCheckPool` withdraws rows of `work.items`. `quality.gold_items.id` and
 * `quality.gold_items.item_id` are different id spaces, the mapping between them is only in 16's schema, and 15
 * may not read `quality.*` (`00` §4). Before this query the hand-off withdrew nothing and a leaked or incorrect
 * reference verdict kept being served as a gold check.
 *
 * The controls are: the answer is the mapping and the gold item's own state and nothing else (no reference values,
 * no rationale — those are `GetGoldSets`, staff-scoped); an unknown id is absent rather than an error; and only
 * the system caller may read it.
 */
import { ListGoldItemWorkItems } from '@pantheons/contracts/quality';
import { createDbHarness, dbActors, fixtureIds, type Harness } from '@pantheons/testing/db';
import { afterAll, describe, expect, test } from 'vitest';
import { queries } from '../../src/registry';

const { withRollback, closeDb } = createDbHarness({ name: 'quality-gold-item-work-items', queries: queries as never });
afterAll(closeDb);

const system = () => dbActors.system('quality.int_test');
const uuid = () => crypto.randomUUID();

interface GoldFixture {
  readonly labOrgId: string;
  readonly goldSetVersionId: string;
  /** gold item id → the work item id it holds a reference verdict for. */
  readonly items: ReadonlyMap<string, string>;
}

/** A draft gold set version with one active and one retired item, each pointing at its own work item. */
async function goldSet(h: Harness): Promise<GoldFixture> {
  const labOrgId = uuid();
  const setRows = await h.sql<{ id: string }>(
    'writer_quality',
    `insert into quality.gold_sets (lab_org_id, field_id, brief_type, name, source, purpose)
     values ($1, $2, 'pairwise', 'Sample gold set', 'client', 'production_reference') returning id`,
    [labOrgId, uuid()],
  );
  const versionRows = await h.sql<{ id: string }>(
    'writer_quality',
    `insert into quality.gold_set_versions (lab_org_id, gold_set_id, version_no, standard_version_id)
     values ($1, $2, 1, $3) returning id`,
    [labOrgId, setRows[0]?.id as string, uuid()],
  );
  const goldSetVersionId = versionRows[0]?.id as string;
  const items = new Map<string, string>();
  for (const status of ['active', 'retired'] as const) {
    const workItemId = uuid();
    // Items join a draft version as `candidate` (quality.gold_items__transition, __guard); the reference and its
    // rationale arrive with the first non-candidate state (ck_gold_items__reference_present).
    const rows = await h.sql<{ id: string }>(
      'writer_quality',
      `insert into quality.gold_items (lab_org_id, gold_set_version_id, item_id) values ($1, $2, $3) returning id`,
      [labOrgId, goldSetVersionId, workItemId],
    );
    const goldItemId = rows[0]?.id as string;
    await h.sql(
      'writer_quality',
      `update quality.gold_items set status = $1, reference_values = '{"choice":"A"}'::jsonb, rationale = 'Sample rationale for the reference verdict.',
              retired_at = case when $1 = 'retired' then now() end,
              retire_reason = case when $1 = 'retired' then 'leaked' end,
              retire_decision_record_id = case when $1 = 'retired' then gen_random_uuid() end
        where id = $2`,
      [status, goldItemId],
    );
    items.set(goldItemId, workItemId);
  }
  return { labOrgId, goldSetVersionId, items };
}

describe('quality.ListGoldItemWorkItems (15 RefreshGoldCheckPool)', () => {
  test('answers the work item, version and status of each gold item, and nothing more', async () => {
    await withRollback(async (h) => {
      const f = await goldSet(h);
      const r = await h.query(ListGoldItemWorkItems, system(), { goldItemIds: [...f.items.keys()] });
      if (!r.ok) throw new Error(r.error.code);
      expect(r.value.length).toBe(2);
      for (const row of r.value) {
        expect(row.itemId).toBe(f.items.get(row.goldItemId));
        expect(row.goldSetVersionId).toBe(f.goldSetVersionId);
        expect(['active', 'retired']).toContain(row.status);
        // The reference itself never leaves 16 through this query (C16: only the id mapping crosses).
        expect(Object.keys(row).sort()).toEqual(['goldItemId', 'goldSetVersionId', 'itemId', 'status']);
      }
      // The retired one is the case that matters: 15 must still be able to resolve it after retirement.
      const retired = r.value.find((x) => x.status === 'retired');
      expect(retired?.itemId).toBe(f.items.get(retired?.goldItemId as string));
    });
  });

  test('an unknown gold item is left out rather than refused, so one bad id cannot block a batch', async () => {
    await withRollback(async (h) => {
      const f = await goldSet(h);
      const known = [...f.items.keys()][0] as string;
      const r = await h.query(ListGoldItemWorkItems, system(), { goldItemIds: [known, uuid()] });
      if (!r.ok) throw new Error(r.error.code);
      expect(r.value.map((x) => x.goldItemId)).toEqual([known]);
      expect((await h.query(ListGoldItemWorkItems, system(), { goldItemIds: [uuid()] })).ok).toBe(true);
    });
  });

  test('only the system caller reads it: a practitioner, staff, a lab member and anonymous are refused', async () => {
    await withRollback(async (h) => {
      const f = await goldSet(h);
      const ids = fixtureIds();
      const goldItemIds = [...f.items.keys()];
      for (const actor of [
        dbActors.practitioner({ ...ids, practitionerId: uuid() }),
        dbActors.staff(ids, ['qa_lead']),
        dbActors.labMember({ ...ids, labOrgId: f.labOrgId }),
        dbActors.anonymous(),
      ]) {
        expect((await h.query(ListGoldItemWorkItems, actor, { goldItemIds })).ok).toBe(false);
      }
    });
  });
});
