/**
 * work.GetPractitionerEngagementTimeStats (15 §5.2 via 35 R-070): the per-practitioner variant 19 needs so a
 * Practice Record entry can show `hours_logged` instead of null. The controls are C20/C9/D-07: the figure is one
 * person's own credited time on one engagement, so the query must answer the system caller and refuse every
 * request actor — above all a lab member, who may never see per-person time.
 */
import { GetPractitionerEngagementTimeStats, GetSubmissionFacts } from '@pantheons/contracts/work';
import { createDbHarness, dbActors, fixtureIds, type Harness } from '@pantheons/testing/db';
import { afterAll, describe, expect, test } from 'vitest';
import { answersSha256 } from '../../src/domain/jcs';
import { ClaimDraftLease, OpenBrief, queries, ReserveNextBrief, SaveDraftAnswer, SubmitBrief } from '../../src/registry';
import { CLAUSE_ID, makeEngagement, makePractitioner, makeStaff, placePractitioner, registerPlugins, system, upstreamFakes, type PractitionerFixture, type UpstreamFakes } from './fixtures';

const state: UpstreamFakes = { restrictions: [], protected: { optedIn: false, categories: null, capReached: false, capResetAt: null }, capSeconds: 2400 };
const { withRollback, closeDb } = createDbHarness({ name: 'work-practitioner-time', queries: [...queries, ...upstreamFakes(state)] });
afterAll(closeDb);

const key = () => crypto.randomUUID();

/** One brief taken from reservation to a submitted (closed) session, with `seconds` of counted time on it. */
async function workOneBrief(h: Harness, p: PractitionerFixture, engagementId: string, seconds: number): Promise<string> {
  // A fresh tab per brief: a draft lease is held per tab, so reusing one across briefs is refused.
  const TAB = crypto.randomUUID();
  const r = await h.command(ReserveNextBrief, p.actor, { engagementId, idempotencyKey: key() });
  if (!r.ok) throw new Error(`reserve ${r.error.code}`);
  if (typeof r.value.briefId !== 'string') throw new Error(`reserve gave no brief: ${r.value.outcome}`);
  const briefId = r.value.briefId;
  const lease = await h.command(ClaimDraftLease, p.actor, { briefId, tabId: TAB, force: false });
  if (!lease.ok) throw new Error(`lease ${lease.error.code}`);
  const open = await h.command(OpenBrief, p.actor, { briefId, tabId: TAB, clientMonoMs: 1000 });
  if (!open.ok) throw new Error(`open ${open.error.code}`);
  // The meter is server-side; the test sets the counted seconds directly rather than waiting out real time.
  await h.sql('writer_work', `update work.work_sessions set logged_seconds = $1 where id = $2`, [seconds, open.value.sessionId]);
  const reason = { text: 'A cites the clause correctly', clause_chips: [CLAUSE_ID], quotes: [] };
  await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: key(), questionKey: 'choice', baseRev: 0, value: { choice: 'A' } });
  await h.command(SaveDraftAnswer, p.actor, { briefId, tabId: TAB, opId: key(), questionKey: 'reason', baseRev: 0, value: reason });
  const full = { choice: { choice: 'A' }, reason };
  const submitted = await h.command(SubmitBrief, p.actor, { briefId, idempotencyKey: key(), answersSha256: await answersSha256(full), tabId: TAB });
  if (!submitted.ok) throw new Error(`submit ${submitted.error.code}`);
  return submitted.value.submissionId as string;
}

describe('work.GetPractitionerEngagementTimeStats (19 hours_logged)', () => {
  test('sums one practitioner’s closed-session time on one engagement', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const p = await makePractitioner(h);
      const e = await makeEngagement(h, 2);
      await placePractitioner(h, p, e);
      await workOneBrief(h, p, e.engagementId, 600);
      await workOneBrief(h, p, e.engagementId, 900);
      const r = await h.query(GetPractitionerEngagementTimeStats, system(), { engagementId: e.engagementId, practitionerId: p.practitionerId });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.value.loggedSeconds).toBe(1500);
      expect(r.value.sessions).toBe(2);
      expect(r.value.briefsWorked).toBe(2);
      expect(r.value.reworkSessions).toBe(0);
      expect(r.value.firstClosedAt).not.toBeNull();
      expect(r.value.lastClosedAt).not.toBeNull();
    });
  });

  test('counts only the named practitioner, and only the named engagement', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const p = await makePractitioner(h);
      const other = await makePractitioner(h);
      // e1 carries two items: p and the other practitioner each author one.
      const e1 = await makeEngagement(h, 2);
      const e2 = await makeEngagement(h, 1);
      await placePractitioner(h, p, e1);
      await placePractitioner(h, p, e2);
      await placePractitioner(h, other, e1);
      await workOneBrief(h, p, e1.engagementId, 300);
      await workOneBrief(h, p, e2.engagementId, 7200);
      await workOneBrief(h, other, e1.engagementId, 4200);
      const mine = await h.query(GetPractitionerEngagementTimeStats, system(), { engagementId: e1.engagementId, practitionerId: p.practitionerId });
      expect(mine.ok && mine.value.loggedSeconds).toBe(300);
      expect(mine.ok && mine.value.sessions).toBe(1);
    });
  });

  test('no work is a zero, never a missing answer (19 must not finalise on a failed fact)', async () => {
    await withRollback(async (h) => {
      const r = await h.query(GetPractitionerEngagementTimeStats, system(), { engagementId: crypto.randomUUID(), practitionerId: crypto.randomUUID() });
      expect(r.ok && r.value).toMatchObject({ loggedSeconds: 0, sessions: 0, briefsWorked: 0, firstClosedAt: null, lastClosedAt: null });
    });
  });

  test('C20/C9/D-07: no lab member, practitioner or staff actor may read per-person time here', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const p = await makePractitioner(h);
      const e = await makeEngagement(h, 1);
      const input = { engagementId: e.engagementId, practitionerId: p.practitionerId };
      const lab = dbActors.labMember({ ...fixtureIds(), labOrgId: e.labOrgId });
      expect((await h.query(GetPractitionerEngagementTimeStats, lab, input)).ok).toBe(false);
      expect((await h.query(GetPractitionerEngagementTimeStats, p.actor, input)).ok).toBe(false);
      const staff = await makeStaff(h, ['supply_ops']);
      expect((await h.query(GetPractitionerEngagementTimeStats, staff, input)).ok).toBe(false);
    });
  });
});

describe('work.GetSubmissionFacts (16 sampling intake and the time-length check)', () => {
  test('carries author, tenant, purpose, the placement and the free-text length', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const p = await makePractitioner(h);
      const e = await makeEngagement(h, 1);
      await placePractitioner(h, p, e);
      const submissionId = await workOneBrief(h, p, e.engagementId, 600);
      const r = await h.query(GetSubmissionFacts, system(), { submissionId });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.value).toMatchObject({
        submissionId,
        labOrgId: e.labOrgId,
        projectId: e.projectId,
        engagementId: e.engagementId,
        authorPractitionerId: p.practitionerId,
        briefTypeCode: 'pairwise',
        purpose: 'production',
        revisionNo: 1,
      });
      // The placement is how the caller reaches the field: 15 holds none.
      expect(r.value.placementId).not.toBeNull();
      // 'A cites the clause correctly' (28) plus the choice value 'A' (1); the clause-chip UUID is an id, not prose.
      expect(r.value.freeTextCharacters).toBe(29);
      expect(r.value.coAuthorPractitionerIds).toEqual([]);
    });
  });

  test('names the other authors of the same item, never the author themself', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const a = await makePractitioner(h);
      const b = await makePractitioner(h);
      const e = await makeEngagement(h, 1, { authorings: 2 });
      await placePractitioner(h, a, e);
      await placePractitioner(h, b, e);
      const submissionId = await workOneBrief(h, a, e.engagementId, 300);
      await workOneBrief(h, b, e.engagementId, 300);
      const r = await h.query(GetSubmissionFacts, system(), { submissionId });
      expect(r.ok && r.value.coAuthorPractitionerIds).toEqual([b.practitionerId]);
    });
  });

  test('an unknown submission is WORK.NOT_FOUND, and no request actor may read it', async () => {
    await withRollback(async (h) => {
      const unknown = await h.query(GetSubmissionFacts, system(), { submissionId: crypto.randomUUID() });
      expect(!unknown.ok && unknown.error.code).toBe('WORK.NOT_FOUND');
      const p = await makePractitioner(h);
      expect((await h.query(GetSubmissionFacts, p.actor, { submissionId: crypto.randomUUID() })).ok).toBe(false);
    });
  });
});

/** The emitted payload of an event, newest first. */
const emitted = (h: Harness, type: string) =>
  h.sql<{ payload: Record<string, unknown> }>('app_system', `select payload from platform.outbox_events where type = $1 order by recorded_at desc`, [type]);

describe('pay_subject on the events 17 prices from (17 §5.4)', () => {
  test('work.brief.submitted and work.work_session.closed both name the pay subject', async () => {
    await withRollback(async (h) => {
      await registerPlugins(h);
      const p = await makePractitioner(h);
      const e = await makeEngagement(h, 1);
      await placePractitioner(h, p, e);
      await workOneBrief(h, p, e.engagementId, 600);
      const submitted = await emitted(h, 'work.brief.submitted');
      // A production brief prices under its brief type, so 17 can pick a rate card without a second query.
      expect(submitted[0]?.payload['pay_subject']).toBe('pairwise');
      const closed = await emitted(h, 'work.work_session.closed');
      expect(closed[0]?.payload['pay_subject']).toBe('pairwise');
      expect(closed[0]?.payload['subject_type']).toBe('brief');
    });
  });
});
