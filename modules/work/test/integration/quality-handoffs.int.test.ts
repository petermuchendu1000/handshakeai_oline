/**
 * The two 16 → 15 hand-offs that were dead, driven end to end against real Postgres through the registered
 * subscribers, with payloads shaped exactly as 16 §5.3 declares them and `modules/quality` emits them — no key
 * more, no key fewer. Both defects survived because nothing ever did that: each handler read a payload key its
 * producer does not declare, so the key was `undefined`, the gate never opened, and the handler answered `ok()`.
 *
 *  1. `quality.ceiling_sample.requested` (`run_id, project_id, standard_version_id, item_ids, raters_per_item,
 *     field_id`) → `IssueCeilingBriefs`. The raters are 15's to propose, from its own placements, and 16's to
 *     approve, through `GetCeilingEligibility` (16 §5.2, caller "15 (ceiling brief reservation)").
 *  2. `quality.gold_item.retired` (`gold_item_id, reason, decision_record_id`) → `RefreshGoldCheckPool`. The gold
 *     item resolves to its work item through 16's `ListGoldItemWorkItems` (16 §5.2 via `35` R-070), because the two
 *     are different id spaces and 15 may not read `quality.*` (`00` §4).
 */
import { defineQuery, formatTypedId, ok, type DomainEvent, type QueryDefinition } from '@pantheons/kernel';
import { GetCeilingEligibility, ListGoldItemWorkItems, QualityCalibrationRoundIssued, QualityCeilingSampleRequested, QualityGoldItemRetired } from '@pantheons/contracts/quality';
import { createDbHarness, type Harness } from '@pantheons/testing/db';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { queries, subscribers } from '../../src/registry';
import { makeEngagement, makePractitioner, placePractitioner, registerPlugins, system, upstreamFakes, type EngagementFixture, type PractitionerFixture, type UpstreamFakes } from './fixtures';

/** What the stand-in for module 16 answers. Reset before every test. */
const q16 = {
  /** Practitioners 16 refuses as ceiling raters (`not_qualified`, or the §4.9.1 share cap). */
  ineligible: new Set<string>(),
  /** gold item id → work item id, as `quality.gold_items.item_id` holds it. */
  goldItems: new Map<string, string>(),
  /** 16 unreachable: every call fails, and 15 must not guess (AP11). */
  unavailable: false,
};

function qualityFakes(): QueryDefinition[] {
  const dependency = { ok: false as const, error: { code: 'QUALITY.DEPENDENCY_UNAVAILABLE', category: 'dependency', messageKey: 'x', refCode: 'ERR-000000' } };
  return [
    defineQuery(GetCeilingEligibility, {
      handler: async (_ctx, input) =>
        q16.unavailable ? (dependency as never) : ok(q16.ineligible.has(input.practitionerId) ? { eligible: false, reason: 'not_qualified' as const } : { eligible: true, reason: 'ok' as const }),
    }),
    defineQuery(ListGoldItemWorkItems, {
      handler: async (_ctx, input) =>
        q16.unavailable
          ? (dependency as never)
          : ok(input.goldItemIds.flatMap((g) => {
              const itemId = q16.goldItems.get(g);
              return itemId === undefined ? [] : [{ goldItemId: g, itemId, goldSetVersionId: GOLD_SET_VERSION_ID, status: 'retired' }];
            })),
    }),
  ] as unknown as QueryDefinition[];
}

const GOLD_SET_VERSION_ID = '0192f2a0-0000-7000-8000-0000000009e0';
const state: UpstreamFakes = { restrictions: [], protected: { optedIn: false, categories: null, capReached: false, capResetAt: null }, capSeconds: 2400 };
const { withRollback, closeDb } = createDbHarness({ name: 'work-quality-handoffs', queries: [...queries, ...upstreamFakes(state), ...qualityFakes()] });
afterAll(closeDb);

beforeEach(() => {
  q16.ineligible.clear();
  q16.goldItems.clear();
  q16.unavailable = false;
});

const subscriberFor = (consumer: string) => {
  const found = subscribers.find((s) => s.consumer === consumer);
  if (!found) throw new Error(`no subscriber ${consumer}`);
  return found;
};

function envelope(type: string, payload: Record<string, unknown>, tenantId: string): DomainEvent {
  return {
    id: crypto.randomUUID(),
    type,
    version: 1,
    occurred_at: new Date().toISOString(),
    aggregate: { type: 'x', id: crypto.randomUUID() },
    actor: { kind: 'system', id: null },
    tenant_id: tenantId,
    subject_practitioner_id: null,
    payload,
  } as unknown as DomainEvent;
}

/** `quality.ceiling_sample.requested` exactly as `StartCeilingMeasurement` emits it (16 §5.3). */
const ceilingSampleRequested = (e: EngagementFixture, itemIds: readonly string[], ratersPerItem: number, runId = crypto.randomUUID()) =>
  envelope(
    QualityCeilingSampleRequested.type,
    {
      run_id: runId,
      project_id: formatTypedId('prj', e.projectId),
      standard_version_id: formatTypedId('std', STANDARD_VERSION_ID),
      item_ids: itemIds.map((i) => formatTypedId('itm', i)),
      raters_per_item: ratersPerItem,
      field_id: formatTypedId('fld', FIELD_ID),
    },
    e.labOrgId,
  );

/** `quality.calibration_round.issued` exactly as 16 emits it (16 §5.3 line 2196: `gold_item_ids`). */
const calibrationRoundIssued = (e: EngagementFixture, practitionerId: string, goldItemIds: readonly string[]) =>
  envelope(
    QualityCalibrationRoundIssued.type,
    {
      round_id: formatTypedId('clr', crypto.randomUUID()),
      practitioner_id: formatTypedId('prc', practitionerId),
      engagement_id: formatTypedId('eng', e.engagementId),
      gold_item_ids: goldItemIds.map((g) => formatTypedId('gld', g)),
    },
    e.labOrgId,
  );

/** `quality.gold_item.retired` exactly as `RetireGoldItem` emits it (16 §5.3). */
const goldItemRetired = (labOrgId: string, goldItemId: string) =>
  envelope(
    QualityGoldItemRetired.type,
    { gold_item_id: formatTypedId('gld', goldItemId), reason: 'leaked', decision_record_id: formatTypedId('dcr', crypto.randomUUID()) },
    labOrgId,
  );

const FIELD_ID = '0192f2a0-0000-7000-8000-00000000f1e0';
const STANDARD_VERSION_ID = '0192f2a0-0000-7000-8000-00000000c0e0';

const ceilingBriefs = (h: Harness, itemIds: readonly string[]) =>
  h.sql<{ item_id: string; practitioner_id: string; purpose: string; role: string; rate_minor: string; currency: string; cap_seconds: number | null }>(
    'writer_work',
    `select item_id, practitioner_id, purpose, role, rate_minor::text as rate_minor, currency, cap_seconds
       from work.briefs where item_id = any($1::uuid[]) order by item_id, practitioner_id`,
    [itemIds as string[]],
  );

const itemStatuses = (h: Harness, itemIds: readonly string[]) =>
  h.sql<{ id: string; status: string; withdrawn_reason: string | null }>('writer_work', `select id, status, withdrawn_reason from work.items where id = any($1::uuid[]) order by id`, [itemIds as string[]]);

async function placed(h: Harness, e: EngagementFixture, n: number): Promise<PractitionerFixture[]> {
  const out: PractitionerFixture[] = [];
  for (let i = 0; i < n; i += 1) {
    const p = await makePractitioner(h);
    await placePractitioner(h, p, e);
    out.push(p);
  }
  return out;
}

describe('work.on_ceiling_sample_requested (16 §4.9.1, 35 R-047)', () => {
  test('the real payload names no practitioners, and ceiling_rater briefs are still issued: raters_per_item per item, paid at the Referee rate', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 2);
      const people = await placed(h, e, 3);
      const event = ceilingSampleRequested(e, e.itemIds, 2);
      // The key the handler used to gate on is absent, because no producer has ever declared or sent it.
      expect(Object.keys(event.payload as Record<string, unknown>)).not.toContain('practitioner_ids');

      const env = await h.environment(system('work.on_ceiling_sample_requested'));
      const r = await subscriberFor('work.on_ceiling_sample_requested').handle(env, event as never);
      expect(r.ok).toBe(true);

      const briefs = await ceilingBriefs(h, e.itemIds);
      expect(briefs.length).toBe(4);
      for (const b of briefs) {
        expect(b.purpose).toBe('ceiling');
        expect(b.role).toBe('ceiling_rater');
        // 16 §4.9.1 step 3: paid at the Referee rate (17's `referee_review` card) with the C1 overrun cap.
        expect(b.rate_minor).toBe('9500');
        expect(b.currency).toBe('GBP');
        expect(b.cap_seconds).toBe(2400);
      }
      for (const itemId of e.itemIds) expect(briefs.filter((b) => b.item_id === itemId).length).toBe(2);
      // Two items at two raters over three candidates: the sample is spread, never piled on one expert
      // (16 §4.9.1 step 2 "no rater on more than quality.ceiling_max_rater_share_bps of items").
      const perPerson = people.map((p) => briefs.filter((b) => b.practitioner_id === p.practitionerId).length);
      expect(perPerson.filter((n) => n > 0).length).toBe(3);
      expect(Math.max(...perPerson)).toBe(2);
    });
  });

  test('a redelivery issues nothing further: the pairings already issued count as issued', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      await placed(h, e, 3);
      const env = await h.environment(system('work.on_ceiling_sample_requested'));
      const sub = subscriberFor('work.on_ceiling_sample_requested');
      const runId = crypto.randomUUID();

      expect((await sub.handle(env, ceilingSampleRequested(e, e.itemIds, 2, runId) as never)).ok).toBe(true);
      const first = (await ceilingBriefs(h, e.itemIds)).map((b) => b.practitioner_id).sort();
      expect(first.length).toBe(2);

      expect((await sub.handle(env, ceilingSampleRequested(e, e.itemIds, 2, runId) as never)).ok).toBe(true);
      expect((await ceilingBriefs(h, e.itemIds)).map((b) => b.practitioner_id).sort()).toEqual(first);
    });
  });

  test('16 decides eligibility: a practitioner it refuses is never issued a ceiling brief', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const people = await placed(h, e, 3);
      q16.ineligible.add(people[0]?.practitionerId as string);
      q16.ineligible.add(people[1]?.practitionerId as string);

      const env = await h.environment(system('work.on_ceiling_sample_requested'));
      expect((await subscriberFor('work.on_ceiling_sample_requested').handle(env, ceilingSampleRequested(e, e.itemIds, 2) as never)).ok).toBe(true);
      const briefs = await ceilingBriefs(h, e.itemIds);
      expect(briefs.map((b) => b.practitioner_id)).toEqual([people[2]?.practitionerId]);
    });
  });

  test('a sample nobody can rate fails loudly (WORK.NOT_ELIGIBLE), rather than passing silently a second time', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      await placed(h, e, 2);
      q16.unavailable = true; // 16 unreachable: fail closed, no brief issued on a guess (AP11)

      const env = await h.environment(system('work.on_ceiling_sample_requested'));
      const r = await subscriberFor('work.on_ceiling_sample_requested').handle(env, ceilingSampleRequested(e, e.itemIds, 2) as never);
      expect(r.ok).toBe(false);
      expect(r.ok === false && r.error.code).toBe('WORK.NOT_ELIGIBLE');
      expect((await ceilingBriefs(h, e.itemIds)).length).toBe(0);
    });
  });

  test('nobody placed on the engagement is also a loud failure, not an empty success', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const env = await h.environment(system('work.on_ceiling_sample_requested'));
      const r = await subscriberFor('work.on_ceiling_sample_requested').handle(env, ceilingSampleRequested(e, e.itemIds, 2) as never);
      expect(r.ok).toBe(false);
      expect(r.ok === false && r.error.code).toBe('WORK.NOT_ELIGIBLE');
    });
  });
});

describe('work.on_gold_item_retired (16 §3.7, 35 R-047)', () => {
  test('the retired gold item resolves to its work item through 16, and that item leaves the pool', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 2);
      const goldItemId = crypto.randomUUID();
      q16.goldItems.set(goldItemId, e.itemIds[0] as string);

      const env = await h.environment(system('work.on_gold_item_retired'));
      const r = await subscriberFor('work.on_gold_item_retired').handle(env, goldItemRetired(e.labOrgId, goldItemId) as never);
      expect(r.ok).toBe(true);

      const rows = await itemStatuses(h, e.itemIds);
      const withdrawn = rows.filter((x) => x.status === 'withdrawn');
      expect(withdrawn.map((x) => x.id)).toEqual([e.itemIds[0]]);
      expect(withdrawn[0]?.withdrawn_reason).toBe('Reference verdict retired');
      // The gold item id is NOT a work item id: the other item of the engagement is untouched, and so is any row
      // that happens to share neither id space.
      expect(rows.filter((x) => x.status === 'queued').map((x) => x.id)).toEqual([e.itemIds[1]]);
    });
  });

  test('16 unreachable: the delivery fails and retries rather than withdrawing nothing and reporting success', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      q16.unavailable = true;
      const env = await h.environment(system('work.on_gold_item_retired'));
      const r = await subscriberFor('work.on_gold_item_retired').handle(env, goldItemRetired(e.labOrgId, crypto.randomUUID()) as never);
      expect(r.ok).toBe(false);
      expect(r.ok === false && r.error.code).toBe('WORK.GOLD_ITEMS_UNAVAILABLE');
      expect((await itemStatuses(h, e.itemIds)).map((x) => x.status)).toEqual(['queued']);
    });
  });

  test('a gold item 16 does not know withdraws nothing, and says so without failing', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const env = await h.environment(system('work.on_gold_item_retired'));
      expect((await subscriberFor('work.on_gold_item_retired').handle(env, goldItemRetired(e.labOrgId, crypto.randomUUID()) as never)).ok).toBe(true);
      expect((await itemStatuses(h, e.itemIds)).map((x) => x.status)).toEqual(['queued']);
    });
  });

  test('the gold set itself being published withdraws nothing (additions arrive as imported items)', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const env = await h.environment(system('work.on_gold_set_published'));
      const event = envelope('quality.gold_set.published', { gold_set_version_id: formatTypedId('gsv', GOLD_SET_VERSION_ID), standard_version_id: formatTypedId('std', STANDARD_VERSION_ID), item_count: 1 }, e.labOrgId);
      expect((await subscriberFor('work.on_gold_set_published').handle(env, event as never)).ok).toBe(true);
      expect((await itemStatuses(h, e.itemIds)).map((x) => x.status)).toEqual(['queued']);
    });
  });
});

/**
 * `work.on_calibration_round_issued` (HO-02, `35` R-037). The third instance in this file of one mistake: the
 * event carries 16's **gold item** ids and the handler used to pass them straight to a `work.items.id` lookup, so
 * nothing matched, the loop never ran, and the command answered `ok({ briefIds: [], created: 0 })` — no
 * calibration brief was ever issued on E-20 or E-22, with no error anywhere. The command's input is now named
 * `goldItemIds` and resolves through 16's `ListGoldItemWorkItems`, exactly as `RefreshGoldCheckPool` does.
 */
describe('work.on_calibration_round_issued (16 §5.3, 35 R-037)', () => {
  test("the round's gold items resolve through 16, and calibration briefs are issued over the work items", async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 2);
      const [person] = await placed(h, e, 1);
      const goldItemIds = [crypto.randomUUID(), crypto.randomUUID()];
      q16.goldItems.set(goldItemIds[0] as string, e.itemIds[0] as string);
      q16.goldItems.set(goldItemIds[1] as string, e.itemIds[1] as string);
      const event = calibrationRoundIssued(e, person?.practitionerId as string, goldItemIds);
      // The payload names gold items and nothing else; there is no work item id in it to take a short cut with.
      expect(Object.keys(event.payload as Record<string, unknown>)).toContain('gold_item_ids');

      const env = await h.environment(system('work.on_calibration_round_issued'));
      const r = await subscriberFor('work.on_calibration_round_issued').handle(env, event as never);
      expect(r.ok).toBe(true);

      const briefs = await ceilingBriefs(h, e.itemIds);
      expect(briefs.length).toBe(2);
      for (const b of briefs) {
        expect(b.purpose).toBe('calibration');
        expect(b.role).toBe('author');
        expect(b.practitioner_id).toBe(person?.practitionerId);
      }
      expect(briefs.map((b) => b.item_id).sort()).toEqual([...e.itemIds].sort());
    });
  });

  test('gold items that resolve to no work item fail loudly (WORK.POOL_EXHAUSTED) rather than reporting an empty success', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const [person] = await placed(h, e, 1);
      // 16 names a gold item it has no work item for — which is what every call looked like before the fix,
      // because a gold item id was being used as a work item id.
      const env = await h.environment(system('work.on_calibration_round_issued'));
      const r = await subscriberFor('work.on_calibration_round_issued').handle(
        env,
        calibrationRoundIssued(e, person?.practitionerId as string, [crypto.randomUUID()]) as never,
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('WORK.POOL_EXHAUSTED');
      const briefs = await ceilingBriefs(h, e.itemIds);
      expect(briefs.length).toBe(0);
    });
  });

  test('16 unreachable: the delivery fails and retries rather than issuing nothing and reporting success', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const e = await makeEngagement(h, 1);
      const [person] = await placed(h, e, 1);
      q16.unavailable = true;
      const env = await h.environment(system('work.on_calibration_round_issued'));
      const r = await subscriberFor('work.on_calibration_round_issued').handle(
        env,
        calibrationRoundIssued(e, person?.practitionerId as string, [crypto.randomUUID()]) as never,
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('WORK.GOLD_ITEMS_UNAVAILABLE');
    });
  });
});
