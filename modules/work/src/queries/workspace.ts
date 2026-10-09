/**
 * Workspace queries (15 §5.2): what W-01–W-04, W-06, E-12 and E-21 render, the Referee's view (W-05), and item
 * content for 16 and 21. Visibility is RLS: a practitioner reads only their own briefs, drafts and sessions; a Referee
 * only submissions `app.can_review_submission` lets them; labs never read these tables (X10, D-07).
 */
import { defineQuery, fail, ok, toUuid, type QueryContext } from '@pantheons/kernel';
import {
  GetBriefWorkspace,
  GetItemContent,
  GetQualificationRun,
  GetSubmissionConfirmation,
  GetSubmissionForReview,
  GetTrainingProgress,
} from '@pantheons/contracts/work';
import { sqlOf } from '@pantheons/db';
import { WORK_ERRORS } from '../domain/errors';
import { orderSeed } from '../domain/reservation';
import { correctionWindowOpen } from '../domain/time-corrections';
import { latestGap, unfilledGapSeconds } from '../domain/work-log';
import { briefsWhere, draftAnswers, findBrief, findDraft, findItem, findSubmission, submissionAnswers } from '../infra/briefs';
import { findConfig } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import { correctionsOfSessions, findTraining } from '../infra/records';
import type { BriefRow, SessionRow } from '../infra/rows';
import { latestSessionOf, sessionEvents, sessionsOfSubject } from '../infra/sessions';

const anyone = (): boolean => true;
const signedInPractitioner = (a: QueryContext['actor']): boolean => a.kind === 'practitioner' && a.practitionerId !== undefined;

const rateOf = (b: BriefRow) => ({ amountMinor: b.rateMinor, unit: b.rateUnit, currency: b.currency });
const estimateOf = (b: { estimateMinSeconds: number; estimateMaxSeconds: number }) => ({ minSeconds: b.estimateMinSeconds, maxSeconds: b.estimateMaxSeconds });
const total = (s: Pick<SessionRow, 'loggedSeconds' | 'addedSeconds' | 'outageCreditSeconds'>) => s.loggedSeconds + s.addedSeconds + s.outageCreditSeconds;

async function sessionView(ctx: QueryContext, s: SessionRow | null) {
  if (!s) return null;
  const gap = latestGap(await sessionEvents(ctx.tx, s.id));
  return {
    sessionId: s.id,
    seq: s.seq,
    status: s.status,
    meterState: s.meterState,
    leadTabId: s.leadTabId,
    countingSince: s.countingSince,
    loggedSeconds: s.loggedSeconds,
    addedSeconds: s.addedSeconds,
    outageCreditSeconds: s.outageCreditSeconds,
    heldSeconds: s.heldSeconds,
    pausedSeconds: s.pausedSeconds,
    latestGap: gap ? { from: gap.from, to: gap.to, unfilledSeconds: unfilledGapSeconds(gap, ctx.now), openedBy: gap.openedBy, cause: gap.cause } : null,
  };
}

export const getBriefWorkspace = defineQuery(GetBriefWorkspace, {
  authorize: signedInPractitioner,
  handler: async (ctx, input) => {
    const brief = await findBrief(ctx.tx, input.briefId);
    if (!brief) return fail(WORK_ERRORS.notFound);
    const config = await findConfig(ctx.tx, brief.briefConfigVersionId);
    if (!config) return fail(WORK_ERRORS.notFound);
    const item = await findItem(ctx.tx, brief.itemId);
    const draft = await findDraft(ctx.tx, brief.id);
    const answers = draft ? await draftAnswers(ctx.tx, brief.id) : [];
    const session = await latestSessionOf(ctx.tx, 'brief', brief.id);
    const submitted = brief.currentSubmissionId ? await submissionAnswers(ctx.tx, brief.currentSubmissionId) : null;
    const reports = await sqlOf(ctx.tx)<{ id: string; ref: string; category: string; status: string; resolution: string | null }[]>`
      select id, ref, category, status, resolution from work.problem_reports where brief_id = ${brief.id} order by created_at`;
    const p = await readNumbers(ctx, [
      'work.autosave_debounce_ms',
      'work.autosave_dirty_interval_seconds',
      'work.heartbeat_interval_seconds',
      'work.idle_hold_minutes',
      'work.draft_lease_ttl_seconds',
      'work.reservation_warning_minutes',
      'work.offline_detect_seconds',
      'work.max_answer_bytes',
      'work.device_draft_ttl_days',
    ]);
    if (!p.ok) return p;
    return ok({
      brief: {
        briefId: brief.id,
        ref: brief.ref,
        status: brief.status,
        purpose: brief.purpose,
        role: brief.role,
        engagementId: brief.engagementId,
        labOrgId: brief.labOrgId,
        qualificationAttemptId: brief.qualificationAttemptId,
        calibrationRoundId: brief.calibrationRoundId,
        itemId: brief.itemId,
        briefTypeCode: config.briefTypeCode,
        briefTypeLabelKey: config.briefTypeLabelKey,
        briefTypeVersion: config.pluginVersion,
        rendererKey: config.rendererKey,
        standardVersionId: brief.standardVersionId,
        estimate: estimateOf(brief),
        rate: rateOf(brief),
        capSeconds: brief.capSeconds,
        protectedCategory: brief.protectedCategory,
        contentNoteKey: item?.contentNoteKey ?? null,
        reservedUntil: brief.reservedUntil,
        reservationFrozenAt: brief.reservationFrozenAt,
        reworkRound: brief.reworkRound,
        challengeState: brief.challengeState,
        returnedAt: brief.returnedAt,
        returnCause: brief.returnCause,
        voidedAt: brief.voidedAt,
        voidCause: brief.voidCause,
        withdrawnReason: item?.withdrawnReason ?? null,
        isLateOffline: brief.isLateOffline,
        currentSubmissionId: brief.currentSubmissionId,
        firstOpenedAt: brief.firstOpenedAt,
        orderSeed: orderSeed(brief.id),
      },
      config: {
        configVersionId: config.id,
        config: config.config,
        mobileOk: config.mobileOk,
        requiresAttestation: config.requiresAttestation,
        allowDeviceCache: config.allowDeviceCache,
        idleHoldMinutes: config.idleHoldMinutes,
      },
      content:
        item === null
          ? { state: 'unavailable' as const, manifest: null }
          : item.status === 'content_deleted' || item.contentManifest === null
            ? { state: 'deleted' as const, manifest: null }
            : { state: 'available' as const, manifest: item.contentManifest },
      draft: draft
        ? {
            draftRev: draft.draftRev,
            leaseTabId: draft.leaseTabId,
            leaseSeenAt: draft.leaseSeenAt,
            uiState: draft.uiState,
            answers: answers.map((a) => ({ questionKey: a.questionKey, value: a.value, rev: a.rev, savedAt: a.savedAt, lastWriterTabId: a.lastWriterTabId })),
          }
        : null,
      submittedAnswers: submitted,
      session: await sessionView(ctx, session),
      reports: reports.map((r) => ({ reportId: r.id, ref: r.ref, category: r.category as never, status: r.status as never, resolution: r.resolution })),
      params: {
        autosaveDebounceMs: p.value['work.autosave_debounce_ms'],
        autosaveDirtyIntervalSeconds: p.value['work.autosave_dirty_interval_seconds'],
        heartbeatIntervalSeconds: p.value['work.heartbeat_interval_seconds'],
        idleHoldMinutes: config.idleHoldMinutes ?? p.value['work.idle_hold_minutes'],
        draftLeaseTtlSeconds: p.value['work.draft_lease_ttl_seconds'],
        reservationWarningMinutes: p.value['work.reservation_warning_minutes'],
        offlineDetectSeconds: p.value['work.offline_detect_seconds'],
        maxAnswerBytes: p.value['work.max_answer_bytes'],
        deviceDraftTtlDays: p.value['work.device_draft_ttl_days'],
      },
    });
  },
});

export const getSubmissionConfirmation = defineQuery(GetSubmissionConfirmation, {
  authorize: signedInPractitioner,
  handler: async (ctx, input) => {
    const brief = await findBrief(ctx.tx, input.briefId);
    if (!brief) return fail(WORK_ERRORS.notFound);
    const config = await findConfig(ctx.tx, brief.briefConfigVersionId);
    if (!config) return fail(WORK_ERRORS.notFound);
    const submission = brief.currentSubmissionId ? await findSubmission(ctx.tx, brief.currentSubmissionId) : null;
    const sessions = await sessionsOfSubject(ctx.tx, 'brief', brief.id);
    const session = submission ? (sessions.find((s) => s.id === submission.workSessionId) ?? null) : (sessions.at(-1) ?? null);
    const corrections = session ? await correctionsOfSessions(ctx.tx, [session.id]) : [];
    const latest = corrections.at(-1) ?? null;
    const logged = session ? total(session) : 0;
    const sql = sqlOf(ctx.tx);
    let nextBrief = null;
    if (brief.engagementId) {
      const next = await sql<{ ready_count: number; code: string }[]>`
        select q.ready_count, t.code from work.brief_queue_counts q join work.brief_types t on t.id = q.brief_type_id
         where q.engagement_id = ${brief.engagementId} and q.ready_count > 0 order by q.ready_count desc limit 1`;
      if (next[0]) {
        const cfg = await sql<{ estimate_min_seconds: number; estimate_max_seconds: number }[]>`
          select c.estimate_min_seconds, c.estimate_max_seconds from work.brief_config_versions c join work.brief_types t on t.id = c.brief_type_id
           where c.scope_type = 'engagement' and c.scope_id = ${brief.engagementId} and c.status = 'published' and t.code = ${next[0].code} limit 1`;
        nextBrief = { readyCount: Number(next[0].ready_count), briefTypeCode: next[0].code, estimate: cfg[0] ? { minSeconds: Number(cfg[0].estimate_min_seconds), maxSeconds: Number(cfg[0].estimate_max_seconds) } : estimateOf(brief) };
      }
    }
    const dayStart = `${ctx.now.slice(0, 10)}T00:00:00.000Z`;
    const today = await sql<{ n: number; s: number }[]>`
      select count(*)::int as n, coalesce(sum(logged_seconds + added_seconds + outage_credit_seconds), 0)::int as s
        from work.work_sessions where subject_type = 'brief' and status = 'closed' and close_reason = 'submitted' and closed_at >= ${dayStart}`;
    const report = await sql<{ ref: string; category: string; route: string }[]>`select ref, category, route from work.problem_reports where brief_id = ${brief.id} order by created_at desc limit 1`;
    return ok({
      briefId: brief.id,
      ref: brief.ref,
      purpose: brief.purpose,
      status: brief.status,
      engagementId: brief.engagementId,
      qualificationAttemptId: brief.qualificationAttemptId,
      briefTypeCode: config.briefTypeCode,
      submission: submission ? { submissionId: submission.id, revisionNo: submission.revisionNo, submittedAt: submission.submittedAt, isOfflineQueued: submission.isOfflineQueued, isLateOffline: brief.isLateOffline } : null,
      time: {
        loggedSeconds: session?.loggedSeconds ?? 0,
        addedSeconds: session?.addedSeconds ?? 0,
        outageCreditSeconds: session?.outageCreditSeconds ?? 0,
        totalSeconds: logged,
        overEstimateSeconds: Math.max(0, logged - brief.estimateMaxSeconds),
        estimate: estimateOf(brief),
        capSeconds: brief.capSeconds,
      },
      rate: rateOf(brief),
      correction: latest
        ? {
            correctionId: latest.id,
            status: latest.status,
            loggedSeconds: latest.loggedSeconds,
            requestedSeconds: latest.requestedSeconds,
            deltaSeconds: latest.deltaSeconds,
            reason: latest.reason,
            decisionReason: latest.decisionReason,
            decisionRecordId: latest.decisionRecordId,
            reviewDueAt: latest.reviewDueAt,
            decidedAt: latest.decidedAt,
            requestedAt: latest.createdAt,
          }
        : null,
      correctionWindowOpen: session ? correctionWindowOpen(session.payCycleCutoffAt, ctx.now) : false,
      sessionId: session?.id ?? null,
      nextBrief,
      today: { briefs: Number(today[0]?.n ?? 0), totalSeconds: Number(today[0]?.s ?? 0) },
      reportedProblem: report[0] ? { ref: report[0].ref, category: report[0].category as never, route: report[0].route as never } : null,
    });
  },
});

export const getQualificationRun = defineQuery(GetQualificationRun, {
  authorize: signedInPractitioner,
  handler: async (ctx, input) => {
    const briefs = await briefsWhere(ctx.tx, { qualificationAttemptId: input.attemptId });
    const rows = [];
    let sum = 0;
    for (const b of briefs) {
      const sessions = await sessionsOfSubject(ctx.tx, 'brief', b.id);
      const seconds = sessions.reduce((n, s) => n + total(s), 0);
      sum += seconds;
      const config = await findConfig(ctx.tx, b.briefConfigVersionId);
      rows.push({ briefId: b.id, ref: b.ref, slotNo: b.slotNo, status: b.status, briefTypeCode: config?.briefTypeCode ?? 'unknown', estimate: estimateOf(b), totalSeconds: seconds, reservedUntil: b.reservedUntil });
    }
    const first = briefs[0] ?? null;
    const firstConfig = first ? await findConfig(ctx.tx, first.briefConfigVersionId) : null;
    return ok({
      attemptId: input.attemptId,
      briefs: rows,
      totalSeconds: sum,
      estimate: briefs.length ? { minSeconds: briefs.reduce((n, b) => n + b.estimateMinSeconds, 0), maxSeconds: briefs.reduce((n, b) => n + b.estimateMaxSeconds, 0) } : null,
      rate: first ? rateOf(first) : null,
      capSeconds: briefs.length && briefs.every((b) => b.capSeconds !== null) ? briefs.reduce((n, b) => n + (b.capSeconds ?? 0), 0) : null,
      allDone: briefs.length > 0 && briefs.every((b) => ['submitted', 'in_review', 'accepted', 'not_accepted', 'set_aside', 'voided', 'rework_requested'].includes(b.status)),
      requiresAttestation: firstConfig?.requiresAttestation ?? false,
      standardVersionId: first?.standardVersionId ?? null,
    });
  },
});

export const getTrainingProgress = defineQuery(GetTrainingProgress, {
  authorize: signedInPractitioner,
  handler: async (ctx, input) => {
    const t = await findTraining(ctx.tx, ctx.actor.practitionerId as string, input.trainingModuleId);
    if (!t) return ok(null);
    const sessions = await sessionsOfSubject(ctx.tx, 'training_module', t.id);
    const current = sessions.find((s) => s.id === t.currentSessionId) ?? sessions.at(-1) ?? null;
    return ok({
      progressId: t.id,
      status: t.status,
      lessons: t.lessons,
      knowledgeCheckAnswers: t.knowledgeCheckAnswers,
      resumePoint: t.resumePoint,
      standardVersionId: t.standardVersionId,
      engagementId: t.engagementId,
      session: await sessionView(ctx, current),
      totalSeconds: sessions.reduce((n, s) => n + total(s), 0),
      startedAt: t.startedAt,
      completedAt: t.completedAt,
    });
  },
});

export const getItemContent = defineQuery(GetItemContent, {
  authorize: anyone,
  handler: async (ctx, input) => {
    const item = await findItem(ctx.tx, input.itemId);
    if (!item) return fail(WORK_ERRORS.notFound);
    return ok({ itemId: item.id, status: item.status, manifest: item.contentManifest, contentSha256: item.contentSha256, contentDeletedAt: item.contentDeletedAt, protectedCategory: item.protectedCategory, contentNoteKey: item.contentNoteKey });
  },
});

/** W-05: the Referee sees the artefacts in the author's order (position-bias honesty), never the author's identity. */
export const getSubmissionForReview = defineQuery(GetSubmissionForReview, {
  authorize: anyone,
  handler: async (ctx, input) => {
    const submission = await findSubmission(ctx.tx, toUuid(input.submissionId));
    if (!submission) return fail(WORK_ERRORS.notFound);
    const sql = sqlOf(ctx.tx);
    // A Referee has no policy on work.briefs or the configuration; the read helper returns the brief facts W-05 needs
    // only to the owner or an assigned Referee (`app.can_review_submission`, 35 R-086), never the author's identity.
    const facts = await sql<{ ref: string; item_id: string; renderer_key: string; code: string; config: Record<string, unknown> }[]>`
      select ref, item_id, renderer_key, code, config from work.review_brief_facts(${submission.id})`;
    const f = facts[0];
    if (!f) return fail(WORK_ERRORS.notFound);
    const item = await findItem(ctx.tx, f.item_id);
    return ok({
      submissionId: submission.id,
      briefId: submission.briefId,
      briefRef: f.ref,
      itemId: f.item_id,
      revisionNo: submission.revisionNo,
      kind: submission.kind,
      submittedAt: submission.submittedAt,
      answers: await submissionAnswers(ctx.tx, submission.id),
      briefTypeCode: f.code,
      rendererKey: f.renderer_key,
      config: f.config,
      content: item?.contentManifest ?? null,
      standardVersionId: submission.standardVersionId,
      orderSeed: orderSeed(submission.briefId),
      clauseCitationIds: [...submission.clauseCitationIds],
      attested: submission.attested,
    });
  },
});

