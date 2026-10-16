/**
 * Work sessions that are not a brief round (15 §3.6, §3.9, §4.13, §4.16; 35 R-038): Referee review sessions opened
 * and closed on 16's events (W-05, Referee time is paid, C1), paid Standards training (E-21), and automatic outage
 * credit for our own outages (D-35). The same Work log rules count their time.
 */
import { defineCommand, fail, instantSchema, ok, toUuid, type Instant } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { WORK_ERRORS } from '../domain/errors';
import { foldEvents, outageCreditFor } from '../domain/work-log';
import { WorkTrainingCompleted, WorkWorkSessionCredited } from '../events';
import { findEligibility } from '../infra/eligibility';
import { readNumbers } from '../infra/parameters';
import { findTraining, findTrainingById, insertTraining, saveTraining } from '../infra/records';
import { findSession, insertSession, openSessionOf, sessionEvents, appendEvent, saveSession } from '../infra/sessions';
import { trainingModule } from '../infra/upstream';
import { closeSession, failNotFound, failTransition, isPractitioner, isSystemActor, practitionerIdOf, typed, workLogParams } from './_shared';

const REVIEW_KINDS = ['review', 'challenge', 'adjudication'] as const;

/**
 * OpenReviewSession (35 R-038): one open session per (review kind, subject), idempotent. The Referee's first tab
 * that sends `opened` leads it; until then nothing counts.
 */
export const OpenReviewSession = defineCommand({
  name: 'work.OpenReviewSession',
  input: z.object({ reviewKind: z.enum(REVIEW_KINDS), subjectId: z.string().min(1), refereePractitionerId: z.string().min(1), engagementId: z.string().min(1).nullable().default(null), labOrgId: z.string().min(1).nullable().default(null) }),
  output: z.object({ sessionId: z.uuid(), created: z.boolean() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const subjectId = toUuid(input.subjectId);
      const rows = await sqlOf(w)<{ id: string }[]>`
        select id from work.work_sessions where subject_type = 'review' and review_kind = ${input.reviewKind} and subject_id = ${subjectId} and status = 'open'`;
      if (rows[0]) return ok({ sessionId: rows[0].id, created: false });
      const seqRows = await sqlOf(w)<{ n: number }[]>`select coalesce(max(seq), 0)::int + 1 as n from work.work_sessions where subject_type = 'review' and subject_id = ${subjectId}`;
      const s = await insertSession(w, {
        labOrgId: input.labOrgId ? toUuid(input.labOrgId) : null,
        practitionerId: toUuid(input.refereePractitionerId),
        subjectType: 'review',
        subjectId,
        reviewKind: input.reviewKind,
        seq: Number(seqRows[0]?.n ?? 1),
        briefId: null,
        engagementId: input.engagementId ? toUuid(input.engagementId) : null,
        placementId: null,
        protectedCategory: null,
        capSeconds: null,
        estimateMinSeconds: null,
        estimateMaxSeconds: null,
        leadTabId: null,
        openedAt: ctx.now,
        meterState: 'suspended',
      });
      return ok({ sessionId: s.id, created: true });
    }),
});

/** CloseReviewSession (35 R-038): closed `decided`; its `work.work_session.closed` is what 17 accrues as review time. */
export const CloseReviewSession = defineCommand({
  name: 'work.CloseReviewSession',
  input: z.object({ reviewKind: z.enum(REVIEW_KINDS), subjectId: z.string().min(1) }),
  output: z.object({ closed: z.boolean() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const params = await workLogParams(ctx);
    if (!params.ok) return params;
    return ctx.asWriter('work', async (w) => {
      const rows = await sqlOf(w)<{ id: string }[]>`
        select id from work.work_sessions where subject_type = 'review' and review_kind = ${input.reviewKind} and subject_id = ${toUuid(input.subjectId)} and status = 'open'`;
      if (!rows[0]) return ok({ closed: false });
      const r = await closeSession(ctx, w, params.value, rows[0].id, 'decided', { present: false });
      return r.ok ? ok({ closed: true }) : r;
    });
  },
});

const trainingOutput = z.object({ progressId: z.uuid(), sessionId: z.uuid().nullable(), status: z.enum(['in_progress', 'completed']) });

/** StartTrainingModule (E-21, §4.16): progress and a `training_module` session; resuming reuses both. */
export const StartTrainingModule = defineCommand({
  name: 'work.StartTrainingModule',
  /** 13's module carries no engagement; E-21 starts from the engagement the module belongs to [decided in build]. */
  input: z.object({ trainingModuleId: z.uuid(), engagementId: z.uuid() }),
  output: trainingOutput,
  consequential: false,
  errors: [WORK_ERRORS.moduleNotAvailable.code, WORK_ERRORS.notEligible.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const pid = practitionerIdOf(ctx);
    const existing = await findTraining(ctx.tx, pid, input.trainingModuleId);
    if (existing?.status === 'completed') return ok({ progressId: existing.id, sessionId: null, status: 'completed' as const });
    const module = await trainingModule(ctx.query, ctx.tx, { trainingModuleId: input.trainingModuleId });
    if (!module.ok || module.value.status !== 'published') return fail({ ...WORK_ERRORS.moduleNotAvailable, details: { cause: module.ok ? module.value.status : module.code } });
    const engagementId = toUuid(input.engagementId);
    const facts = await findEligibility(ctx.tx, pid, engagementId);
    if (!facts || facts.placementStatus !== 'active') return fail(WORK_ERRORS.notEligible);
    return ctx.asWriter('work', async (w) => {
      const progress =
        existing ??
        (await insertTraining(w, {
          practitionerId: pid,
          trainingModuleId: input.trainingModuleId,
          standardVersionId: toUuid(module.value.standardVersionId),
          engagementId,
          placementId: facts.placementId,
          labOrgId: facts.labOrgId,
          startedAt: ctx.now,
        }));
      const open = await openSessionOf(w, 'training_module', progress.id);
      if (open) return ok({ progressId: progress.id, sessionId: open.id, status: 'in_progress' as const });
      const seqRows = await sqlOf(w)<{ n: number }[]>`select coalesce(max(seq), 0)::int + 1 as n from work.work_sessions where subject_type = 'training_module' and subject_id = ${progress.id}`;
      const s = await insertSession(w, {
        labOrgId: progress.labOrgId,
        practitionerId: pid,
        subjectType: 'training_module',
        subjectId: progress.id,
        reviewKind: null,
        seq: Number(seqRows[0]?.n ?? 1),
        briefId: null,
        engagementId,
        placementId: progress.placementId,
        protectedCategory: null,
        capSeconds: null,
        estimateMinSeconds: null,
        estimateMaxSeconds: null,
        leadTabId: null,
        openedAt: ctx.now,
        meterState: 'suspended',
      });
      await saveTraining(w, progress.id, { currentSessionId: s.id });
      await ctx.recordAudit({ action: 'create', objectType: 'training_progress', objectId: progress.id, labOrgId: progress.labOrgId, subjectPractitionerId: pid });
      return ok({ progressId: progress.id, sessionId: s.id, status: 'in_progress' as const });
    });
  },
});

/** SaveTrainingProgress: lesson completion, formative knowledge-check answers (never graded), resume point. */
export const SaveTrainingProgress = defineCommand({
  name: 'work.SaveTrainingProgress',
  input: z.object({
    progressId: z.uuid(),
    lessonKey: z.string().min(1).max(100).optional(),
    lessonCompleted: z.boolean().default(false),
    knowledgeCheck: z.object({ key: z.string().min(1).max(100), answer: z.unknown() }).optional(),
    resumePoint: z.string().max(100).nullable().optional(),
  }),
  output: trainingOutput,
  consequential: false,
  errors: [WORK_ERRORS.invalidTransition.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const t = await findTrainingById(ctx.tx, input.progressId);
    if (!t || t.practitionerId !== practitionerIdOf(ctx)) return failNotFound();
    if (t.status !== 'in_progress') return failTransition(t.status, 'in_progress');
    return ctx.asWriter('work', async (w) => {
      const lessons = { ...t.lessons };
      if (input.lessonKey && input.lessonCompleted && !lessons[input.lessonKey]) lessons[input.lessonKey] = { completed_at: ctx.now };
      const kc = input.knowledgeCheck ? { ...t.knowledgeCheckAnswers, [input.knowledgeCheck.key]: input.knowledgeCheck.answer } : undefined;
      await saveTraining(w, t.id, { lessons, ...(kc ? { knowledgeCheckAnswers: kc } : {}), ...(input.resumePoint !== undefined ? { resumePoint: input.resumePoint } : {}) });
      return ok({ progressId: t.id, sessionId: t.currentSessionId, status: 'in_progress' as const });
    });
  },
});

/** CompleteTrainingModule: every required lesson done; the session closes `completed` and is paid (C1). */
export const CompleteTrainingModule = defineCommand({
  name: 'work.CompleteTrainingModule',
  input: z.object({ progressId: z.uuid() }),
  output: trainingOutput,
  consequential: false,
  errors: [WORK_ERRORS.lessonsIncomplete.code, WORK_ERRORS.moduleNotAvailable.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const pid = practitionerIdOf(ctx);
    const t = await findTrainingById(ctx.tx, input.progressId);
    if (!t || t.practitionerId !== pid) return failNotFound();
    if (t.status === 'completed') return ok({ progressId: t.id, sessionId: t.currentSessionId, status: 'completed' as const });
    const module = await trainingModule(ctx.query, ctx.tx, { trainingModuleId: t.trainingModuleId });
    if (!module.ok) return fail({ ...WORK_ERRORS.moduleNotAvailable, details: { cause: module.code } });
    const missing = module.value.lessons.filter((l) => l.required && !t.lessons[l.key]).map((l) => l.key);
    if (missing.length > 0) return fail({ ...WORK_ERRORS.lessonsIncomplete, details: { missing: missing.join(',') } });
    const params = await workLogParams(ctx);
    if (!params.ok) return params;
    return ctx.asWriter('work', async (w) => {
      const open = await openSessionOf(w, 'training_module', t.id);
      let sessionId = t.currentSessionId;
      if (open) {
        const closed = await closeSession(ctx, w, params.value, open.id, 'completed', { present: true });
        if (!closed.ok) return closed;
        sessionId = closed.value.id;
      }
      if (sessionId === null) return failNotFound();
      await saveTraining(w, t.id, { status: 'completed', completedAt: ctx.now });
      const emitted = await ctx.emit(
        WorkTrainingCompleted,
        { progress_id: typed.training(t.id), training_module_id: t.trainingModuleId, standard_version_id: t.standardVersionId, engagement_id: t.engagementId, placement_id: t.placementId, session_id: typed.session(sessionId) },
        { aggregateId: t.id, tenantId: t.labOrgId, subjectPractitionerId: pid },
      );
      if (!emitted.ok) return emitted;
      return ok({ progressId: t.id, sessionId, status: 'completed' as const });
    });
  },
});

/**
 * CreditOutageTime (§4.13, D-35): automatic, never on request. Gaps that a heartbeat timeout or an offline spell
 * opened and that overlap a resolved incident's window are credited, bounded by `work.outage_credit_max_minutes` and
 * never double-paying time the practitioner already added. Each credit carries a system Decision Record
 * (`TIME-CREDIT/outage`); no credit is applied without one. Behind flag `work.outage_auto_credit`.
 */
export const CreditOutageTime = defineCommand({
  name: 'work.CreditOutageTime',
  input: z.object({ incidentId: z.string().min(1), incidentRef: z.string().regex(/^INC-[0-9A-HJKMNP-TV-Z]{6}$/), startedAt: instantSchema, resolvedAt: instantSchema }),
  output: z.object({ credited: z.number().int().nonnegative(), sessions: z.number().int().nonnegative(), enabled: z.boolean() }),
  consequential: true,
  reasonFamily: 'TIME-CREDIT',
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const flags = await ctx.flags.evaluate(['work.outage_auto_credit']);
    if (flags['work.outage_auto_credit'] !== true) {
      // Disabled by flag (D-35 decided differently): nothing is credited, and the absence of a DR is deliberate.
      return fail({ code: 'WORK.OUTAGE_CREDIT_DISABLED', category: 'precondition' });
    }
    const p = await readNumbers(ctx, ['work.outage_credit_max_minutes']);
    if (!p.ok) return p;
    const window = { from: input.startedAt, to: input.resolvedAt };
    return ctx.asWriter('work', async (w) => {
      const candidates = await sqlOf(w)<{ id: string }[]>`
        select distinct e.session_id as id from work.work_log_events e
         where e.type = 'focus_lost' and e.cause in ('heartbeat_timeout','offline') and e.occurred_at < ${window.to}
           and exists (select 1 from work.work_sessions s where s.id = e.session_id and (s.closed_at is null or s.closed_at > ${window.from}))
           and not exists (select 1 from work.work_log_events c where c.session_id = e.session_id and c.type = 'outage_credit' and c.incident_ref = ${input.incidentRef})`;
      let credited = 0;
      let sessions = 0;
      for (const c of candidates) {
        const session = await findSession(w, c.id, true);
        if (!session) continue;
        const folded = foldEvents(await sessionEvents(w, session.id));
        let seconds = 0;
        let gapFrom: Instant | null = null;
        for (const g of folded.gaps) {
          if (g.openedBy !== 'focus_lost' || (g.cause !== 'heartbeat_timeout' && g.cause !== 'offline')) continue;
          const s = outageCreditFor(g, window, ctx.now, p.value['work.outage_credit_max_minutes'] * 60);
          if (s > seconds) {
            seconds = s;
            gapFrom = g.from;
          }
        }
        if (seconds <= 0 || gapFrom === null) continue;
        const dr = await ctx.recordDecision({
          action: 'TIME-CREDIT/outage',
          // `FAMILY/code`: `standing._record_decision` splits the reason code on `/` to resolve it in the published
          // taxonomy (18 §2.2), so `TIME-CREDIT-OUTAGE` could never resolve — and the taxonomy cannot even hold it
          // (`ck_reason_codes__code` is `^[a-z][a-z0-9_]{1,63}$`).
          reasonCode: 'TIME-CREDIT/outage',
          reasoning: `Work log credit for time lost to platform incident ${input.incidentRef}.`,
          subject: { type: 'work_session', id: session.id },
          subjectPractitionerId: session.practitionerId,
          ...(session.labOrgId ? { labOrgId: session.labOrgId } : {}),
          commitments: ['C1'],
          facts: { seconds, incident_ref: input.incidentRef },
        });
        if (!dr.ok) return dr;
        await appendEvent(w, { sessionId: session.id, type: 'outage_credit', cause: 'incident', source: 'system', tabId: null, occurredAt: ctx.now, clientEventId: null, clientOccurredAt: null, clientMonoMs: null, seconds, refersToGapFrom: gapFrom, incidentRef: input.incidentRef, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        await saveSession(w, session.id, { ...session, outageCreditSeconds: session.outageCreditSeconds + seconds });
        if (session.status === 'closed') {
          const e = await ctx.emit(WorkWorkSessionCredited, { session_id: typed.session(session.id), seconds, incident_ref: input.incidentRef, decision_record_id: dr.value.decisionRecordId }, { aggregateId: session.id, tenantId: session.labOrgId, subjectPractitionerId: session.practitionerId });
          if (!e.ok) return e;
        }
        credited += seconds;
        sessions += 1;
      }
      if (sessions === 0) {
        // Nothing to credit is still a decision the incident was checked against (one DR, no Work log change).
        const dr = await ctx.recordDecision({ action: 'TIME-CREDIT/outage', reasonCode: 'TIME-CREDIT/outage', reasoning: `No Work log gaps overlapped platform incident ${input.incidentRef}.`, subject: { type: 'incident', id: toUuid(input.incidentId) }, commitments: ['C1'] });
        if (!dr.ok) return dr;
      }
      return ok({ credited, sessions, enabled: true });
    });
  },
});

