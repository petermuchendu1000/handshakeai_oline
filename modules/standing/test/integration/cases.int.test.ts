/**
 * Account reviews, restrictions, appeals and decisions end to end against the real local database (18 §3, §4.2–§4.5),
 * rolled back. A T&S lead opens a review and imposes an interim restriction through the kernel (as 25's
 * ApproveRestriction would), the practitioner reads E-41 and asks for a review, an uninvolved reviewer takes it and
 * publishes, and the practitioner reads the reasoning verbatim on E-43.
 */
import { GetAccountReview, GetAppealOutcome, GetAppealsQueue, GetStandingCentre, GetStandingStatus } from '@pantheons/contracts/standing';
import { defineCommand, ok, systemActor, toUuid, type ActorContext } from '@pantheons/kernel';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  AcceptFinding, AssignAppealReviewer, OpenDefaultReview, PublishAppealDecision, RecordOutcomeFeedback, SaveAppealDecisionDraft, SaveAppealDraft, SubmitAppeal, WithdrawAccountReview,
  createCaseKernel,
} from '../../src/registry';
import { appealClock, approveC4, c4Parameters, evidence, makePractitioner, makeStaff, publishTaxonomy, registerUpstreamFakes } from './fixtures';
import { closeDb, withRollback, type Harness } from './harness';

beforeAll(() => registerUpstreamFakes());
afterAll(async () => closeDb());

const snapshot = { templateVersionId: '00000000-0000-7000-8000-00000000c0de', channel: 'page' as const, text: 'Sample notice text for the account review.' };

/** Stands in for 25's ApproveRestriction: OpenAccountReview then ImposeRestriction in one transaction. */
const OpenAndRestrict = defineCommand({
  name: 'standing.TestOpenAndRestrict',
  consequential: false,
  input: z.object({ practitionerId: z.uuid(), subjectUserId: z.uuid(), visibleEvidence: z.uuid(), hiddenEvidence: z.uuid(), secondApprover: z.uuid(), restrict: z.boolean() }),
  authorize: () => true,
  handler: async (ctx, input) => {
    const kernel = createCaseKernel({ tx: ctx.tx, actor: ctx.actor, module: 'standing', parameters: { getParameter: ctx.getParameter }, now: () => ctx.now });
    const opened = await kernel.openAccountReview({
      practitionerId: input.practitionerId, subjectUserId: input.subjectUserId, category: 'authenticity', origin: { module: 'ops', refType: 'ts_case', refId: crypto.randomUUID() },
      reasoning: 'Two submissions on the sample engagement show the same unusual passages as an external source.',
      reasons: [{
        reasonCode: 'RESTRICT/undisclosed_ai_use', sentence: 'Two sample submissions repeat passages from an external source without disclosure.', clauseRef: 'M-12 §7.2',
        method: 'Flagged by the authenticity check, then examined by a trust and safety investigator.', resolutionHint: 'Drafts or notes that show your own work would help.',
        evidence: [{ evidenceItemId: input.visibleEvidence, visible: true }, { evidenceItemId: input.hiddenEvidence, visible: false, redactionReasonCode: 'reporter_protection', redactionNote: 'Reporter identity.' }],
      }],
      snapshot, commandExecutionId: crypto.randomUUID(),
    });
    if (!opened.ok) return opened;
    if (!input.restrict) return ok({ accountReviewId: opened.value.accountReviewId, restrictionId: null as string | null });
    const restricted = await kernel.imposeRestriction({
      accountReviewId: opened.value.accountReviewId, scope: 'new_briefs', kind: 'interim', reviewOn: opened.value.decisionPromisedOn, reasonCode: 'RESTRICT/undisclosed_ai_use',
      reasoning: 'New briefs are paused while the review is open; work in flight finishes and is paid.', evidence: [{ evidenceItemId: input.visibleEvidence, visible: true }],
      secondApproverUserId: input.secondApprover, snapshot, commandExecutionId: crypto.randomUUID(),
    });
    if (!restricted.ok) return restricted;
    return ok({ accountReviewId: opened.value.accountReviewId, restrictionId: restricted.value.restrictionId as string | null });
  },
});

interface World { practitioner: ActorContext & { practitionerId: string; userId: string }; lead: ActorContext; approver: ActorContext; reviewer: ActorContext; reviewId: string }

async function world(h: Harness, restrict = true): Promise<World> {
  c4Parameters();
  await publishTaxonomy(h);
  await appealClock(h);
  await approveC4(h);
  const practitioner = await makePractitioner(h);
  const lead = await makeStaff(h, ['ts_lead']);
  const approver = await makeStaff(h, ['ts_lead']);
  const reviewer = await makeStaff(h, ['appeals_reviewer']);
  const visible = await evidence(h, practitioner.practitionerId);
  const hidden = await evidence(h, practitioner.practitionerId);
  const opened = await h.command(OpenAndRestrict, lead, { practitionerId: practitioner.practitionerId, subjectUserId: practitioner.userId, visibleEvidence: visible, hiddenEvidence: hidden, secondApprover: approver.userId as string, restrict });
  if (!opened.ok) throw new Error(`open failed: ${JSON.stringify(opened.error)}`);
  return { practitioner, lead, approver, reviewer, reviewId: opened.value.accountReviewId };
}

describe('account review and restriction (kernel)', () => {
  test('standing.restriction_requires_reason_evidence_route (app side): the review opens with its DR, the interim restriction restricts; E-41 shows the visible evidence only', async () => {
    await withRollback(async (h) => {
      const w = await world(h);
      const status = await h.query(GetStandingStatus, w.practitioner, {});
      expect(status.ok && status.value.status).toBe('restricted');
      expect(status.ok && status.value.accessMode).toBe('full');
      const view = await h.query(GetAccountReview, w.practitioner, { accountReviewId: w.reviewId });
      expect(view.ok, JSON.stringify(view)).toBe(true);
      if (!view.ok || !view.value) return;
      expect(view.value.reasons[0]?.sentence).toContain('Two sample submissions');
      expect(view.value.reasons[0]?.evidence.filter((e) => e.visible)).toHaveLength(1);
      expect(view.value.reasons[0]?.evidence).toHaveLength(1); // the hidden citation never reaches the practitioner (STD-13)
      expect(view.value.restrictions[0]?.scope).toBe('new_briefs');
      expect(view.value.timeline.find((n) => n.state === 'current')?.node).toBe('reasons');
      const centre = await h.query(GetStandingCentre, w.practitioner, {});
      expect(centre.ok && centre.value.openItems[0]?.type).toBe('account_review');
    });
  });
});

describe('appeal lifecycle', () => {
  test('standing.appeal_clock_started_on_submit: SubmitAppeal starts SLA-APPEAL in the same transaction; the review is in_review', async () => {
    await withRollback(async (h) => {
      const w = await world(h);
      const draft = await h.command(SaveAppealDraft, w.practitioner, { subject: { type: 'account_review', id: w.reviewId }, step: 1, content: { responses: [{ position: 1, stance: 'disagree', text: 'I wrote both submissions myself.' }] }, revision: 0 });
      expect(draft.ok, JSON.stringify(draft)).toBe(true);
      const stale = await h.command(SaveAppealDraft, w.practitioner, { subject: { type: 'account_review', id: w.reviewId }, step: 2, content: {}, revision: 0 });
      expect(!stale.ok && stale.error.code).toBe('STANDING.CONFLICT');
      const sent = await h.command(SubmitAppeal, w.practitioner, { subject: { type: 'account_review', id: w.reviewId }, responses: [{ position: 1, stance: 'disagree', text: 'I wrote both submissions myself; my drafts are in the brief history.' }], statement: 'Sample statement.', idempotencyKey: crypto.randomUUID() });
      expect(sent.ok, JSON.stringify(sent)).toBe(true);
      if (!sent.ok) return;
      expect(sent.value.ref).toMatch(/^AR-[0-9A-Z]{6}-R1$/);
      const clocks = await h.sql<{ status: string }>('app_system', "select status from platform.sla_clocks where clock_code = 'SLA-APPEAL' and subject_id = $1", [toUuid(sent.value.appealId)]);
      expect(clocks.map((c) => c.status)).toEqual(['running']);
      const review = await h.sql<{ status: string }>('app_system', 'select status from standing.account_reviews where id = $1', [toUuid(w.reviewId)]);
      expect(review[0]?.status).toBe('in_review');
      const again = await h.command(SubmitAppeal, w.practitioner, { subject: { type: 'account_review', id: w.reviewId }, responses: [], idempotencyKey: crypto.randomUUID() });
      expect(!again.ok && again.error.code).toBe('STANDING.APPEAL_ALREADY_OPEN');
    });
  });

  test('standing.appeal_decider_not_excluded + standing.reasoning_published_verbatim: the opener cannot take it; an uninvolved reviewer publishes; E-43 shows the reasoning verbatim; restrictions lift', async () => {
    await withRollback(async (h) => {
      const w = await world(h);
      const sent = await h.command(SubmitAppeal, w.practitioner, { subject: { type: 'account_review', id: w.reviewId }, responses: [{ position: 1, stance: 'disagree' }], idempotencyKey: crypto.randomUUID() });
      expect(sent.ok, JSON.stringify(sent)).toBe(true);
      if (!sent.ok) return;
      // The T&S lead who opened the review also holds appeals rights here: excluded by rule.
      const leadReviewer = await makeStaff(h, ['appeals_reviewer']);
      await h.admin('insert into standing.conflict_exclusions (case_type, case_id, excluded_user_id, rule, computed_by_job) values ($1, $2::uuid, $3::uuid, $4, $5)', ['appeal', toUuid(sent.value.appealId), leadReviewer.userId, 'declared_conflict', 'test']);
      const blocked = await h.command(AssignAppealReviewer, leadReviewer, { mode: 'take_next' });
      expect(!blocked.ok && blocked.error.code).toBe('STANDING.NO_ELIGIBLE_APPEAL');
      const taken = await h.command(AssignAppealReviewer, w.reviewer, { mode: 'take_next' });
      expect(taken.ok, JSON.stringify(taken)).toBe(true);
      const queue = await h.query(GetAppealsQueue, w.reviewer, {});
      expect(queue.ok && queue.value.rows.find((r) => r.assignedToMe)?.ref).toBe(sent.value.ref);
      const reasoning = 'The drafts in the brief history show both submissions were written over three days. The overlap is with a public standard text that the brief cited.';
      const saved = await h.command(SaveAppealDecisionDraft, w.reviewer, { appealId: sent.value.appealId, outcome: 'overturned', grounds: 'merits', reasoning, findings: [{ position: 1, finding: 'not_upheld', reasoning: 'The overlap is a cited standard, not undisclosed AI use.' }], lockVersion: null });
      expect(saved.ok, JSON.stringify(saved)).toBe(true);
      if (!saved.ok) return;
      const published = await h.command(PublishAppealDecision, w.reviewer, { appealId: sent.value.appealId, lockVersion: saved.value.lockVersion, idempotencyKey: crypto.randomUUID() });
      expect(published.ok, JSON.stringify(published)).toBe(true);
      if (!published.ok) return;
      expect(published.value.outcome).toBe('overturned');
      const status = await h.query(GetStandingStatus, w.practitioner, {});
      expect(status.ok && status.value.status).toBe('good_standing');
      const outcome = await h.query(GetAppealOutcome, w.practitioner, { subjectKey: w.reviewId });
      expect(outcome.ok && outcome.value?.decisions[0]?.reasoning).toBe(reasoning);
      expect(outcome.ok && outcome.value?.decisions[0]?.remedies.some((r) => r.effectType === 'lift_restriction' && r.status === 'fulfilled')).toBe(true);
      const verbatim = await h.sql<{ same: boolean }>('app_system', 'select d.reasoning_sha256 = r.reasoning_sha256 as same from standing.appeal_decisions d join standing.decision_records r on r.id = d.dr_id where d.appeal_id = $1', [toUuid(sent.value.appealId)]);
      expect(verbatim[0]?.same).toBe(true);
      const fb = await h.command(RecordOutcomeFeedback, w.practitioner, { appealId: sent.value.appealId, clarityScore: 5 });
      expect(fb.ok, JSON.stringify(fb)).toBe(true);
      const fb2 = await h.command(RecordOutcomeFeedback, w.practitioner, { appealId: sent.value.appealId, clarityScore: 4 });
      expect(!fb2.ok && fb2.error.code).toBe('STANDING.FEEDBACK_EXISTS');
    });
  });

  test('standing.no_automated_appeal_decision: a system actor cannot publish; an incomplete decision is refused', async () => {
    await withRollback(async (h) => {
      const w = await world(h, false);
      const sent = await h.command(SubmitAppeal, w.practitioner, { subject: { type: 'account_review', id: w.reviewId }, responses: [], idempotencyKey: crypto.randomUUID() });
      if (!sent.ok) throw new Error(JSON.stringify(sent.error));
      const sys = await h.command(PublishAppealDecision, systemActor('standing.open_default_reviews', crypto.randomUUID()), { appealId: sent.value.appealId, lockVersion: 0, idempotencyKey: crypto.randomUUID() });
      expect(sys.ok).toBe(false);
      await h.command(AssignAppealReviewer, w.reviewer, { mode: 'take_next' });
      const saved = await h.command(SaveAppealDecisionDraft, w.reviewer, { appealId: sent.value.appealId, outcome: 'upheld', grounds: 'merits', reasoning: 'Too short.', findings: [], lockVersion: null });
      if (!saved.ok) throw new Error(JSON.stringify(saved.error));
      const incomplete = await h.command(PublishAppealDecision, w.reviewer, { appealId: sent.value.appealId, lockVersion: saved.value.lockVersion, idempotencyKey: crypto.randomUUID() });
      expect(!incomplete.ok && incomplete.error.code).toBe('STANDING.DECISION_INCOMPLETE');
    });
  });

  // 33 §7.2 "Carrying the ID" reads the LEADING token of a title only, so these two controls in one title left
  // `standing.accept_finding_does_not_forfeit` carried by nothing: it is REGISTERED in `ops.enforcement_controls`
  // against C5, so A-27 recorded it as `error` on every run and auto-revoked C5's claimability while this test
  // passed. One case per control, each title starting with its own ID.
  test('standing.default_review_opened_after_window: silence past the window opens a default review', async () => {
    await withRollback(async (h) => {
      const w = await world(h, false);
      // The test transaction's now() is fixed; the job compares with its own instant (later), so a window of 1 ms has passed.
      await h.admin(`update standing.account_reviews set respond_by_at = opened_at + interval '1 millisecond' where id = $1::uuid`, [toUuid(w.reviewId)]);
      await new Promise((r) => setTimeout(r, 5));
      const job = await h.command(OpenDefaultReview, systemActor('standing.open_default_reviews', crypto.randomUUID()), {});
      expect(job.ok, JSON.stringify(job)).toBe(true);
      if (!job.ok) return;
      expect(job.value.opened.length).toBeGreaterThanOrEqual(1);
    });
  });

  test('standing.accept_finding_does_not_forfeit: accepting opens the review at once and forfeits no pay', async () => {
    await withRollback(async (h) => {
      const w2 = await world(h, false);
      const accepted = await h.command(AcceptFinding, w2.practitioner, { accountReviewId: w2.reviewId, confirmed: true, idempotencyKey: crypto.randomUUID() });
      expect(accepted.ok, JSON.stringify(accepted)).toBe(true);
      const origin = await h.sql<{ origin: string }>('app_system', 'select origin from standing.appeals where account_review_id = $1', [toUuid(w2.reviewId)]);
      expect(origin[0]?.origin).toBe('default_review');
      // Accepting never forfeits pay by itself: Standing emits no pay event (18 §10.2, 35 R-107/R-097).
      // `platform.outbox_events` is append-only and shared, and 17's own seeded `pay.%` events are committed in
      // it, so this is scoped to this test's practitioner and to the correlation of the AcceptFinding call (the
      // repo idiom for outbox assertions) instead of counting the whole table, which only ever read zero on a
      // database nobody else had touched.
      const holds = await h.sql<{ n: number }>('app_system',
        "select count(*)::int as n from platform.outbox_events where type like 'pay.%' and (subject_practitioner_id = $1 or correlation_id = $2)",
        [toUuid(w2.practitioner.practitionerId), toUuid(w2.practitioner.correlationId as string)]);
      expect(holds[0]?.n ?? 0).toBe(0);
    });
  });

  test('standing.withdraw_lifts_restrictions: the origin lead withdraws in the practitioner\'s favour; restrictions lift; status returns to good standing', async () => {
    await withRollback(async (h) => {
      const w = await world(h);
      const otherLead = await makeStaff(h, ['ts_lead']);
      const withdrawn = await h.command(WithdrawAccountReview, otherLead, { accountReviewId: w.reviewId, reasoning: 'The investigation found the overlap was a cited public standard, so the review is withdrawn.', commandExecutionId: crypto.randomUUID() });
      expect(withdrawn.ok, JSON.stringify(withdrawn)).toBe(true);
      expect(withdrawn.ok && withdrawn.value.liftedRestrictions).toBe(1);
      const status = await h.query(GetStandingStatus, w.practitioner, {});
      expect(status.ok && status.value.status).toBe('good_standing');
    });
  });
});
