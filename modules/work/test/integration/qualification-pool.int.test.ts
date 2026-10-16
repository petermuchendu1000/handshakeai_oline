/**
 * The qualification item pool, end to end against real Postgres (15 §3.1, §4.12, §5.1; 12 §2.2 `item_set_ref`;
 * C15; E-12, E-14). Every test is one transaction, always rolled back.
 *
 * THE DEFECT THESE TESTS PIN. `work.items.pool_type` admits `qualification` and
 * `work.IssueQualificationBriefs` reads exactly that pool, but `insertItem` had one caller in the repository —
 * `ingestRows` inside `work.ImportItems`, which requires an engagement-scoped configuration, a matching tenant
 * and an `api_key` actor on the `api` channel. So no qualification pool could be created, every attempt met
 * `WORK.POOL_EXHAUSTED`, and E-12 (sit a qualification) and E-14 (retake) were unreachable. The first test below
 * reproduces that state; the rest drive the real chain over a pool `work.AddQualificationItems` created.
 *
 * The acceptance path is the real one, not a shortcut: a staff actor publishes a `qualification`-scoped
 * configuration through `work.DraftBriefConfigVersion` / `work.PublishBriefConfigVersion`, authors the item set
 * through `work.AddQualificationItems`, and then the real `vetting.qualification_attempt.started` envelope —
 * shaped exactly as 12 §5.3 declares it — goes through the registered `work.on_qualification_attempt_started`
 * subscriber, which runs `IssueQualificationBriefs` as the system actor.
 */
import { formatTypedId, ok, type DomainEvent, type QueryDefinition } from '@pantheons/kernel';
import { GetQualificationRunSpec, VettingQualificationAttemptStarted } from '@pantheons/contracts/vetting';
import { createDbHarness, type Harness } from '@pantheons/testing/db';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { AddQualificationItems, DraftBriefConfigVersion, ImportItems, IssueQualificationBriefs, PublishBriefConfigVersion, queries, subscribers } from '../../src/registry';
import { makeEngagement, makePractitioner, makeStaff, PAIRWISE_CONFIG, PAIRWISE_CONTENT, registerPlugins, STANDARD_VERSION_ID, system, upstreamFakes, type PractitionerFixture, type UpstreamFakes } from './fixtures';
import type { ActorContext } from '@pantheons/kernel';

/** What the stand-in for module 12 answers `GetQualificationRunSpec` with. Reset before every test. */
const q12: { attempts: Map<string, { practitionerId: string; qualificationId: string; briefCount: number }> } = { attempts: new Map() };

const FIELD_ID = '0192f2a0-0000-7000-8000-00000000f2e0';

function vettingFakes(): QueryDefinition[] {
  return [
    {
      descriptor: GetQualificationRunSpec,
      handler: async (_ctx: unknown, input: { attemptId: string }) => {
        const a = q12.attempts.get(input.attemptId);
        if (!a) return ok(null);
        return ok({
          attemptId: input.attemptId,
          status: 'in_progress' as const,
          practitionerId: a.practitionerId,
          qualificationId: a.qualificationId,
          qualificationVersionId: a.qualificationId,
          fieldId: FIELD_ID,
          // 12 §2.2: the pool IS the qualification (`pool_id` = this qualification).
          itemPoolId: a.qualificationId,
          itemSetRef: a.qualificationId,
          labOrgId: null,
          briefCount: a.briefCount,
          briefTypeIds: [],
          standardVersionId: STANDARD_VERSION_ID,
          rateCardId: STANDARD_VERSION_ID,
          estimateMinSeconds: 600,
          estimateMaxSeconds: 1080,
          resumeBy: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          aiToolsPolicy: 'not_allowed' as const,
          proctoring: 'none' as const,
        });
      },
    },
  ] as unknown as QueryDefinition[];
}

const state: UpstreamFakes = { restrictions: [], protected: { optedIn: false, categories: null, capReached: false, capResetAt: null }, capSeconds: 2400 };
// The shared fixture stubs `GetQualificationRunSpec` as unavailable; a registry refuses a second registration of
// the same name, so it is replaced rather than added to.
const upstream = upstreamFakes(state).filter((q) => (q as { descriptor: { name: string } }).descriptor.name !== GetQualificationRunSpec.name);
const { withRollback, closeDb } = createDbHarness({ name: 'work-qualification-pool', queries: [...queries, ...upstream, ...vettingFakes()] });
afterAll(closeDb);

beforeEach(() => {
  q12.attempts.clear();
});

const subscriberFor = (consumer: string) => {
  const found = subscribers.find((s) => s.consumer === consumer);
  if (!found) throw new Error(`no subscriber ${consumer}`);
  return found;
};

/** `vetting.qualification_attempt.started` exactly as 12 §5.3 declares it: no more keys, no fewer. */
function attemptStarted(attemptId: string, qualificationVersionId: string, briefCount: number): DomainEvent {
  return {
    id: crypto.randomUUID(),
    type: VettingQualificationAttemptStarted.type,
    version: 1,
    occurred_at: new Date().toISOString(),
    aggregate: { type: 'qualification_attempt', id: attemptId },
    actor: { kind: 'system', id: null },
    // A platform qualification has no tenant (C15), and the event carries none.
    tenant_id: null,
    subject_practitioner_id: null,
    payload: { attempt_id: formatTypedId('qat', attemptId), qualification_version_id: formatTypedId('qav', qualificationVersionId), brief_count: briefCount },
  } as unknown as DomainEvent;
}

const qualificationRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    content: {
      ...PAIRWISE_CONTENT,
      prompt: { kind: 'prose', text: `Sample qualification prompt ${i + 1}: which response explains the dosage rule more accurately?` },
      artefacts: [
        { key: 'A', kind: 'markdown', text: `Sample qualification response A ${i + 1}.` },
        { key: 'B', kind: 'markdown', text: `Sample qualification response B ${i + 1}.` },
      ],
    },
    priority: n - i,
  }));

/** A published `qualification`-scoped configuration with no tenant, through the real two commands (§3.4). */
async function publishQualificationConfig(h: Harness, staff: ActorContext, qualificationId: string): Promise<string> {
  const versions = await h.sql<{ id: string }>('app_system', `select v.id from work.brief_type_versions v join work.brief_types t on t.id = v.brief_type_id where t.code = 'pairwise' and v.status = 'active'`);
  const briefTypeVersionId = versions[0]?.id;
  if (!briefTypeVersionId) throw new Error('no active pairwise version');
  const draft = await h.command(DraftBriefConfigVersion, staff, {
    scopeType: 'qualification',
    scopeId: qualificationId,
    labOrgId: null,
    briefTypeVersionId,
    config: PAIRWISE_CONFIG,
    estimateMinSeconds: 600,
    estimateMaxSeconds: 1080,
    requiresAttestation: true,
  });
  expect(draft.ok, JSON.stringify(draft)).toBe(true);
  if (!draft.ok) throw new Error('draft');
  const published = await h.command(PublishBriefConfigVersion, staff, { configVersionId: draft.value.configVersionId, changeClass: 'initial' });
  expect(published.ok, JSON.stringify(published)).toBe(true);
  if (!published.ok) throw new Error('publish');
  expect(published.value.status).toBe('published');
  return draft.value.configVersionId;
}

const poolItems = (h: Harness, qualificationId: string) =>
  h.sql<{ id: string; lab_org_id: string | null; pool_type: string; pool_id: string; project_id: string | null; engagement_id: string | null; item_import_id: string | null; external_ref: string | null; status: string; content_sha256: string; priority: number }>(
    'app_system',
    `select id, lab_org_id, pool_type, pool_id, project_id, engagement_id, item_import_id, external_ref, status, content_sha256, priority
       from work.items where pool_type = 'qualification' and pool_id = $1 order by priority desc, id`,
    [qualificationId],
  );

const briefsOfAttempt = (h: Harness, attemptId: string) =>
  h.sql<{ id: string; item_id: string; purpose: string; role: string; slot_no: number; lab_org_id: string | null; engagement_id: string | null; placement_id: string | null; practitioner_id: string; status: string; rate_minor: string; cap_seconds: number | null }>(
    'app_system',
    `select id, item_id, purpose, role, slot_no, lab_org_id, engagement_id, placement_id, practitioner_id, status, rate_minor::text as rate_minor, cap_seconds
       from work.briefs where qualification_attempt_id = $1 order by slot_no`,
    [attemptId],
  );

async function attempt(h: Harness, qualificationId: string, briefCount: number): Promise<{ attemptId: string; p: PractitionerFixture }> {
  const p = await makePractitioner(h);
  const attemptId = crypto.randomUUID();
  q12.attempts.set(attemptId, { practitionerId: p.practitionerId, qualificationId, briefCount });
  return { attemptId, p };
}

describe('the qualification item pool was uncreatable (15 §5.1, §4.12; E-12, E-14)', () => {
  test('with no pool, IssueQualificationBriefs answers POOL_EXHAUSTED — the state every attempt was in', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const qualificationId = crypto.randomUUID();
      const { attemptId } = await attempt(h, qualificationId, 3);

      const r = await h.command(IssueQualificationBriefs, system('work.on_qualification_attempt_started'), { attemptId });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe('WORK.POOL_EXHAUSTED');
      expect(r.error.details).toMatchObject({ needed: 3, found: 0 });
    });
  });

  test('ImportItems is the wrong door and now says which condition is unmet, naming the right command', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const configId = await publishQualificationConfig(h, staff, qualificationId);

      // The lab import, pointed at a published qualification configuration: exactly what the deep seed's
      // `07-qualification` step did. It used to answer a bare `WORK.CONFIG_NOT_PUBLISHED` for a configuration
      // that WAS published — the §5.1 code is unchanged, but the unmet condition is now in `details`.
      const r = await h.command(ImportItems, staff, {
        engagementId: qualificationId,
        projectId: crypto.randomUUID(),
        labOrgId: crypto.randomUUID(),
        briefConfigVersionId: configId,
        source: 'upload',
        fileId: crypto.randomUUID(),
        rows: qualificationRows(2),
        idempotencyKey: `sample-wrong-door-${qualificationId}`,
      });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe('WORK.CONFIG_NOT_PUBLISHED');
      expect(r.error.details).toMatchObject({ unmet: 'scope_type', expected: 'engagement', actual: 'qualification', hint: 'work.AddQualificationItems' });
    });
  });

  test('a published engagement configuration under the wrong tenant names the tenant, not the publication state', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 0);
      const staff = await makeStaff(h, ['delivery_lead']);
      const otherTenant = crypto.randomUUID();
      const r = await h.command(ImportItems, staff, {
        engagementId: e.engagementId,
        projectId: e.projectId,
        labOrgId: otherTenant,
        briefConfigVersionId: e.configId,
        source: 'upload',
        fileId: crypto.randomUUID(),
        rows: qualificationRows(1),
        idempotencyKey: `sample-wrong-tenant-${otherTenant}`,
      });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe('WORK.CONFIG_NOT_PUBLISHED');
      expect(r.error.details).toMatchObject({ unmet: 'tenant', expected: otherTenant, actual: e.labOrgId });
    });
  });
});

describe('work.AddQualificationItems (15 §3.1, §5.1; C15)', () => {
  test('items land in the qualification pool carrying no tenant, no project, no engagement and no import row (C15)', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const configId = await publishQualificationConfig(h, staff, qualificationId);

      const r = await h.command(AddQualificationItems, staff, { qualificationId, briefConfigVersionId: configId, rows: qualificationRows(4), idempotencyKey: `sample-qual-items-${qualificationId}` });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (!r.ok) return;
      expect(r.value.acceptedCount).toBe(4);
      expect(r.value.rejectedCount).toBe(0);
      expect(r.value.alreadyPresentCount).toBe(0);
      expect(r.value.poolId).toBe(qualificationId);

      const items = await poolItems(h, qualificationId);
      expect(items.length).toBe(4);
      for (const i of items) {
        // C15 (15 §1.3): "qualification-set items carry no tenant"; `ck_items__tenant_or_platform_set` permits
        // the null only for these pool types, and `ck_items__engagement_pool` is not engaged.
        expect(i.lab_org_id).toBeNull();
        expect(i.project_id).toBeNull();
        expect(i.engagement_id).toBeNull();
        // §2.2 `item_import_id`: "Null for items created by the system"; `item_imports.lab_org_id` is not null,
        // so a tenant-free import row is not representable and none is written.
        expect(i.item_import_id).toBeNull();
        expect(i.external_ref).toBeNull();
        expect(i.pool_type).toBe('qualification');
        expect(i.pool_id).toBe(qualificationId);
        expect(i.status).toBe('queued');
      }
      // No lab queue projection for a pool with no engagement (§2.2 `brief_queue_counts`).
      const counts = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from work.brief_queue_counts');
      expect(counts[0]?.n).toBe(0);
    });
  });

  test('a second call with the same rows adds nothing: the pool de-duplicates on content_sha256', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const configId = await publishQualificationConfig(h, staff, qualificationId);
      const rows = qualificationRows(3);

      const first = await h.command(AddQualificationItems, staff, { qualificationId, briefConfigVersionId: configId, rows, idempotencyKey: `sample-dedupe-a-${qualificationId}` });
      expect(first.ok, JSON.stringify(first)).toBe(true);
      // A DIFFERENT idempotency key, so the kernel claim cannot be what makes this idempotent — the content hash is.
      const second = await h.command(AddQualificationItems, staff, { qualificationId, briefConfigVersionId: configId, rows, idempotencyKey: `sample-dedupe-b-${qualificationId}` });
      expect(second.ok, JSON.stringify(second)).toBe(true);
      if (!first.ok || !second.ok) return;
      expect(second.value.acceptedCount).toBe(0);
      expect(second.value.alreadyPresentCount).toBe(3);
      expect([...second.value.itemIds].sort()).toEqual([...first.value.itemIds].sort());
      expect((await poolItems(h, qualificationId)).length).toBe(3);
    });
  });

  test('row errors are per row with a path and a code, and the good rows still land', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const configId = await publishQualificationConfig(h, staff, qualificationId);

      const r = await h.command(AddQualificationItems, staff, {
        qualificationId,
        briefConfigVersionId: configId,
        rows: [
          ...qualificationRows(1),
          // Fails the plugin's `contentSchema(config)`: pairwise needs exactly two artefacts.
          { content: { ...PAIRWISE_CONTENT, artefacts: [{ key: 'A', kind: 'markdown', text: 'Sample lone response.' }] } },
          // `external_ref` is refused on a platform set: its unique index is tenant+project scoped.
          { ...qualificationRows(1)[0], external_ref: 'sample-qual-1' },
          // A Protected category without its content note (C14 reveal rule).
          { content: PAIRWISE_CONTENT, protected_category: 'graphic_injury' },
        ],
        idempotencyKey: `sample-row-errors-${qualificationId}`,
      });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (!r.ok) return;
      expect(r.value.acceptedCount).toBe(1);
      expect(r.value.rejectedCount).toBe(3);
      expect(r.value.errors).toEqual([
        { row: 2, path: 'content.artefacts', code: 'WORK.CONTENT_INVALID' },
        { row: 3, path: 'external_ref', code: 'WORK.ROW_INVALID' },
        { row: 4, path: 'content_note_key', code: 'WORK.CONTENT_NOTE_REQUIRED' },
      ]);
      expect((await poolItems(h, qualificationId)).length).toBe(1);
    });
  });

  test('a practitioner cannot author the platform set, and staff without the grant are refused', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const configId = await publishQualificationConfig(h, staff, qualificationId);
      const input = { qualificationId, briefConfigVersionId: configId, rows: qualificationRows(1), idempotencyKey: `sample-forbidden-${qualificationId}` };

      const p = await makePractitioner(h);
      const asPractitioner = await h.command(AddQualificationItems, p.actor, input);
      expect(asPractitioner.ok).toBe(false);

      // Staff, but holding a role that `brief_configs:write` is not granted to (`app.staff_can` decides).
      const wrongRole = await makeStaff(h, ['qa_lead']);
      const asWrongRole = await h.command(AddQualificationItems, wrongRole, input);
      expect(asWrongRole.ok).toBe(false);

      expect((await poolItems(h, qualificationId)).length).toBe(0);
    });
  });

  test('a client-provided (tenanted) qualification configuration is refused while 12 Q-3 / D-09 is open', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const labOrgId = crypto.randomUUID();
      const rows = await h.sql<{ id: string; brief_type_id: string }>('writer_work', `
        insert into work.brief_config_versions (lab_org_id, scope_type, scope_id, brief_type_id, brief_type_version_id, version_no, config, config_schema_version,
          config_sha256, estimate_min_seconds, estimate_max_seconds)
        select '${labOrgId}', 'qualification', '${qualificationId}', t.id, t.current_version_id, 1, '${JSON.stringify(PAIRWISE_CONFIG)}'::jsonb, 1, repeat('c', 64), 600, 1080
          from work.brief_types t where t.code = 'pairwise'
        returning id, brief_type_id`);
      const configId = rows[0]?.id;
      if (!configId) throw new Error('config insert');
      // A configuration starts as a draft (`brief_config_versions` guard, §3.4); published in place here because
      // the point of this test is the TENANT on a qualification-scoped configuration, which 12 Q-3 provides for.
      await h.sql('writer_work', `update work.brief_config_versions set status = 'published', change_class = 'initial', published_at = now(), published_by = gen_random_uuid(), effective_at = now() where id = '${configId}'`);

      const r = await h.command(AddQualificationItems, staff, { qualificationId, briefConfigVersionId: configId, rows: qualificationRows(1), idempotencyKey: `sample-client-set-${qualificationId}` });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe('WORK.CONFIG_INVALID');
      expect(r.error.details).toMatchObject({ field: 'lab_org_id', reason: 'client_provided_qualification_set_undecided' });
    });
  });
});

describe('the paid qualification run, end to end (15 §4.12; E-12)', () => {
  test('the real vetting.qualification_attempt.started event issues briefs over the authored pool', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const configId = await publishQualificationConfig(h, staff, qualificationId);
      const added = await h.command(AddQualificationItems, staff, { qualificationId, briefConfigVersionId: configId, rows: qualificationRows(6), idempotencyKey: `sample-e2e-items-${qualificationId}` });
      expect(added.ok, JSON.stringify(added)).toBe(true);
      if (!added.ok) return;

      const { attemptId, p } = await attempt(h, qualificationId, 5);
      const env = await h.environment(system('work.on_qualification_attempt_started'));
      const delivered = await subscriberFor('work.on_qualification_attempt_started').handle(env, attemptStarted(attemptId, qualificationId, 5) as never);
      expect(delivered.ok, JSON.stringify(delivered)).toBe(true);

      const briefs = await briefsOfAttempt(h, attemptId);
      expect(briefs.length).toBe(5);
      for (const [n, b] of briefs.entries()) {
        expect(b.purpose).toBe('qualification');
        expect(b.role).toBe('author');
        expect(b.slot_no).toBe(n + 1);
        expect(b.practitioner_id).toBe(p.practitionerId);
        expect(b.status).toBe('reserved');
        // A qualification brief belongs to no tenant, no engagement and no placement (§2.2, C15).
        expect(b.lab_org_id).toBeNull();
        expect(b.engagement_id).toBeNull();
        expect(b.placement_id).toBeNull();
        // 12's rate snapshot and the C1 overrun cap come from 17's `qualification` card, not a placement rate.
        expect(b.rate_minor).toBe('9500');
        expect(b.cap_seconds).toBe(2400);
      }
      // Each brief is on a distinct item of the pool, highest priority first (`ix_items__queue`).
      const items = await poolItems(h, qualificationId);
      expect(new Set(briefs.map((b) => b.item_id)).size).toBe(5);
      expect(briefs.map((b) => b.item_id)).toEqual(items.slice(0, 5).map((i) => i.id));
      // E-12 "Resume any time in the next 7 days" (`work.qualification_reservation_days`).
      const reserved = await h.sql<{ days: number }>('app_system', `select round(extract(epoch from (reserved_until - now())) / 86400)::int as days from work.briefs where id = $1`, [briefs[0]?.id as string]);
      expect(reserved[0]?.days).toBe(7);
      // Each brief has its draft, so W-01 can open it (§4.2).
      const drafts = await h.sql<{ n: number }>('app_system', 'select count(*)::int as n from work.brief_drafts where brief_id = any($1::uuid[])', [briefs.map((b) => b.id)]);
      expect(drafts[0]?.n).toBe(5);
    });
  });

  test('a redelivery issues nothing further, and a thin pool is reported as POOL_EXHAUSTED rather than part-issued', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const configId = await publishQualificationConfig(h, staff, qualificationId);
      expect((await h.command(AddQualificationItems, staff, { qualificationId, briefConfigVersionId: configId, rows: qualificationRows(2), idempotencyKey: `sample-thin-${qualificationId}` })).ok).toBe(true);

      // Three briefs wanted, two items in the pool: 12 is told, nobody is issued a short run (§5.1).
      const short = await attempt(h, qualificationId, 3);
      const r = await h.command(IssueQualificationBriefs, system('work.on_qualification_attempt_started'), { attemptId: short.attemptId });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('WORK.POOL_EXHAUSTED');
      expect((await briefsOfAttempt(h, short.attemptId)).length).toBe(0);

      // Two briefs wanted: issued, and a redelivery of the same event returns the same briefs.
      const fits = await attempt(h, qualificationId, 2);
      const env = await h.environment(system('work.on_qualification_attempt_started'));
      const sub = subscriberFor('work.on_qualification_attempt_started');
      expect((await sub.handle(env, attemptStarted(fits.attemptId, qualificationId, 2) as never)).ok).toBe(true);
      const first = (await briefsOfAttempt(h, fits.attemptId)).map((b) => b.id);
      expect(first.length).toBe(2);
      expect((await sub.handle(env, attemptStarted(fits.attemptId, qualificationId, 2) as never)).ok).toBe(true);
      expect((await briefsOfAttempt(h, fits.attemptId)).map((b) => b.id)).toEqual(first);
    });
  });

  test('a retake draws unseen items only, so E-14 never re-serves a brief the applicant has already answered', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const staff = await makeStaff(h, ['delivery_lead']);
      const qualificationId = crypto.randomUUID();
      const configId = await publishQualificationConfig(h, staff, qualificationId);
      expect((await h.command(AddQualificationItems, staff, { qualificationId, briefConfigVersionId: configId, rows: qualificationRows(4), idempotencyKey: `sample-retake-${qualificationId}` })).ok).toBe(true);

      const p = await makePractitioner(h);
      const env = await h.environment(system('work.on_qualification_attempt_started'));
      const sub = subscriberFor('work.on_qualification_attempt_started');

      const firstAttempt = crypto.randomUUID();
      q12.attempts.set(firstAttempt, { practitionerId: p.practitionerId, qualificationId, briefCount: 2 });
      expect((await sub.handle(env, attemptStarted(firstAttempt, qualificationId, 2) as never)).ok).toBe(true);
      const seen = (await briefsOfAttempt(h, firstAttempt)).map((b) => b.item_id);
      expect(seen.length).toBe(2);

      // E-14: the retake is a new attempt for the same person on the same qualification.
      const retake = crypto.randomUUID();
      q12.attempts.set(retake, { practitionerId: p.practitionerId, qualificationId, briefCount: 2 });
      expect((await sub.handle(env, attemptStarted(retake, qualificationId, 2) as never)).ok).toBe(true);
      const retakeItems = (await briefsOfAttempt(h, retake)).map((b) => b.item_id);
      expect(retakeItems.length).toBe(2);
      expect(retakeItems.filter((i) => seen.includes(i))).toEqual([]);
    });
  });
});
