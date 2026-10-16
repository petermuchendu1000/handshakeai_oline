/**
 * Item import integration tests (15 §2.2 `work.item_imports`, §3.2, §4.10, §5.1): every test is one
 * transaction, always rolled back.
 *
 * `work.item_imports` encodes the arrival channel in two SQL guards that the command must satisfy before it
 * writes (15 §2.2: `api_key_id` "When `source = api`", `source_file_id` "null for API rows posted inline"):
 * `ck_item_imports__api` (`source <> 'api' or api_key_id is not null`) and `ck_item_imports__file`
 * (`source = 'api' or source_file_id is not null`). A caller that names a channel it is not on must get a
 * documented error (§5.1: `CONFIG_NOT_PUBLISHED`, `IMPORT_FILE_UNREADABLE`, `FORBIDDEN`), never a raw 23514.
 */
import { createDbHarness } from '@pantheons/testing/db';
import { afterAll, describe, expect, test } from 'vitest';
import { ImportItems, queries } from '../../src/registry';
import { makeEngagement, makeStaff, PAIRWISE_CONTENT, registerPlugins, upstreamFakes, type UpstreamFakes } from './fixtures';
import type { ActorContext } from '@pantheons/kernel';

const state: UpstreamFakes = { restrictions: [], protected: { optedIn: false, categories: null, capReached: false, capResetAt: null }, capSeconds: 2400 };
const { withRollback, closeDb } = createDbHarness({ name: 'work', queries: [...queries, ...upstreamFakes(state)] });
afterAll(closeDb);

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    external_ref: `sample-import-${i + 1}`,
    content: { ...PAIRWISE_CONTENT, artefacts: [{ key: 'A', kind: 'markdown', text: `Sample response A ${i + 1}.` }, { key: 'B', kind: 'markdown', text: `Sample response B ${i + 1}.` }] },
    priority: n - i,
  }));

/** A lab API key actor (00 §5.5): no user, an `apiKeyId` and the tenant the key is bound to. */
const apiKeyActor = (labOrgId: string, apiKeyId: string): ActorContext => ({
  kind: 'api_key',
  userId: null,
  apiKeyId,
  labOrgId,
  correlationId: crypto.randomUUID(),
  locale: 'en',
  timeZone: 'UTC',
});

describe('work.ImportItems channel guards (§2.2, §3.2, §4.10)', () => {
  test('a lab API key import posts rows inline, records the key, and queues the items', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 0);
      const apiKeyId = crypto.randomUUID();
      const r = await h.command(ImportItems, apiKeyActor(e.labOrgId, apiKeyId), {
        engagementId: e.engagementId,
        projectId: e.projectId,
        labOrgId: e.labOrgId,
        briefConfigVersionId: e.configId,
        source: 'api',
        rows: rows(2),
        idempotencyKey: `sample-api-${apiKeyId}`,
      });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (!r.ok) return;
      expect(r.value.status).toBe('completed');
      expect(r.value.acceptedCount).toBe(2);
      const imp = await h.sql<{ source: string; api_key_id: string | null; source_file_id: string | null }>(
        'app_system',
        'select source, api_key_id, source_file_id from work.item_imports where id = $1',
        [r.value.importId],
      );
      expect(imp[0]?.source).toBe('api');
      expect(imp[0]?.api_key_id).toBe(apiKeyId);
      expect(imp[0]?.source_file_id).toBeNull();
      const items = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from work.items where item_import_id = $1', [r.value.importId]);
      expect(items[0]?.n).toBe(2);
    });
  });

  test('a staff import cannot claim the lab-API channel: FORBIDDEN, not a 23514 from ck_item_imports__api', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 0);
      const staff = await makeStaff(h, ['delivery_lead']);
      const r = await h.command(ImportItems, staff, {
        engagementId: e.engagementId,
        projectId: e.projectId,
        labOrgId: e.labOrgId,
        briefConfigVersionId: e.configId,
        source: 'api',
        rows: rows(1),
        idempotencyKey: `sample-staff-api-${e.engagementId}`,
      });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe('WORK.FORBIDDEN');
      const imp = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from work.item_imports where engagement_id = $1', [e.engagementId]);
      expect(imp[0]?.n).toBe(0);
    });
  });

  test('an upload or bucket import without a stored file is refused, not a 23514 from ck_item_imports__file', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 0);
      const staff = await makeStaff(h, ['delivery_lead']);
      const r = await h.command(ImportItems, staff, {
        engagementId: e.engagementId,
        projectId: e.projectId,
        labOrgId: e.labOrgId,
        briefConfigVersionId: e.configId,
        source: 'upload',
        rows: rows(1),
        idempotencyKey: `sample-staff-upload-${e.engagementId}`,
      });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe('WORK.IMPORT_FILE_UNREADABLE');
      const imp = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from work.item_imports where engagement_id = $1', [e.engagementId]);
      expect(imp[0]?.n).toBe(0);
    });
  });
});
