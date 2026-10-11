/**
 * Event handlers and scheduled jobs of module 12 that are not part of a page flow (12 §5.4, §7): retargeting on an
 * engagement closing, panel membership outcomes, SLA breaches, the account-deletion eraser, the D-08 redaction and
 * C15 recording-deletion jobs, the intent purge, the nightly checklist refresh, the clock reconciliation, the
 * grader handover and the jurisdiction re-evaluation. Each is a command run by its subscriber or job as
 * `systemActor(<consumer or job>)`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingApplicationWithdrawn, VettingQualificationAttemptWithdrawn } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { addDaysToInstant, addHoursToInstant, utcDate } from '../domain/dates';
import { resolveEligibility } from '../domain/eligibility';
import { appendEvent, deleteExpiredIntents, findActiveApplication, getApplication, listApplicationsOf, listApplicationsWhere, updateApplication } from '../infra/applications-repo';
import { attemptsDue, getAttempt, listAttempts, updateAttempt } from '../infra/attempts-repo';
import { isUnderLegalHold, readClock, recordDeletionReceipt, requestFileDeletion, stopClockIfOpen } from '../infra/kernel';
import { clearRecording, currentEligibility, decidedBefore, deleteApplicationEvidence, deleteDecisionTexts, deleteTextsOf, recordingsDue, screeningFilesOf } from '../infra/other-repos';
import { readNumber } from '../infra/parameters';
import { asRetention } from '../infra/rows';
import { callUpstream, GetIdentitySummary } from '../infra/upstream';
import { applicationClock, applyChecklist } from './checklist';
import { proposeEligibilityDraft } from './propose-eligibility-decline';
import { locateAttempt } from './record-qualification-grade';
import { refreshOpenChecklists } from './qualification-support';
import { errorsOf, inSavepoint, isSystemFor, vfail } from './support';

const system = (actor: { kind: string }) => actor.kind === 'system';

/** `labs.engagement.closed` → open applications to the engagement move to its field panel (never withdrawn silently). */
export const RetargetApplications = defineCommand({
  name: 'vetting.RetargetApplications',
  input: z.object({ engagementId: z.uuid() }),
  output: z.object({ retargeted: z.number().int(), kept: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: system,
  handler: async (ctx, input) => {
    const apps = await listApplicationsWhere(ctx.tx, { statuses: ['in_progress', 'under_review', 'information_requested'], engagementId: input.engagementId, limit: 1000 });
    let retargeted = 0;
    let kept = 0;
    for (const app of apps) {
      const duplicate = await findActiveApplication(ctx.tx, app.practitionerId, app.panelId, null);
      await ctx.asWriter('vetting', async (w) => {
        if (duplicate) {
          // An application to the panel already exists: this one stays as it is and the timeline says why.
          await appendEvent(w, { applicationId: app.id, kind: 'retargeted', occurredAt: ctx.now, facts: { engagement_closed: true, panel_application_ref: duplicate.ref } });
          kept += 1;
          return;
        }
        await updateApplication(w, app.id, { targetType: 'panel', engagementId: null });
        await appendEvent(w, { applicationId: app.id, kind: 'retargeted', occurredAt: ctx.now, facts: { engagement_closed: true } });
        retargeted += 1;
      });
    }
    return ok({ retargeted, kept });
  },
});

/** `staffing.panel_membership.admitted` / `.waitlisted` → timeline events; E-05 and E-14 show the membership state. */
export const RecordMembershipOutcome = defineCommand({
  name: 'vetting.RecordMembershipOutcome',
  input: z.object({ practitionerId: z.uuid(), panelId: z.uuid(), outcome: z.enum(['admitted', 'waitlisted']), expectedAdmissionOn: z.string().nullable().default(null) }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  errors: [],
  authorize: system,
  handler: async (ctx, input) => {
    const apps = (await listApplicationsOf(ctx.tx, input.practitionerId)).filter((a) => a.panelId === input.panelId && a.status === 'decided');
    const app = apps[0];
    if (!app) return ok({ recorded: false });
    await ctx.asWriter('vetting', (w) => appendEvent(w, { applicationId: app.id, kind: input.outcome === 'admitted' ? 'panel_admitted' : 'panel_waitlisted', occurredAt: ctx.now, facts: input.expectedAdmissionOn ? { expected_admission_on: input.expectedAdmissionOn } : {} }));
    return ok({ recorded: true });
  },
});

/** `platform.sla_clock.breached` → the honest overdue state on E-05 / E-14 (`is_overdue`). */
export const MarkOverdue = defineCommand({
  name: 'vetting.MarkOverdue',
  input: z.object({ clockCode: z.string(), subjectType: z.string(), subjectId: z.uuid() }),
  output: z.object({ marked: z.boolean() }),
  consequential: false,
  errors: [],
  authorize: system,
  handler: async (ctx, input) => {
    if (input.clockCode === 'SLA-APP-DECIDE' && input.subjectType === 'application') {
      const app = await getApplication(ctx.tx, input.subjectId);
      if (!app) return ok({ marked: false });
      await ctx.asWriter('vetting', (w) => updateApplication(w, app.id, { isOverdue: true }));
      return ok({ marked: true });
    }
    if (input.clockCode === 'SLA-QUAL-RESULT' && input.subjectType === 'qualification_attempt') {
      const attempt = await getAttempt(ctx.tx, input.subjectId);
      if (!attempt) return ok({ marked: false });
      await ctx.asWriter('vetting', (w) => updateAttempt(w, attempt.id, { isOverdue: true }));
      return ok({ marked: true });
    }
    return ok({ marked: false });
  },
});

/** `work.brief.submitted` (qualification) → attempt progress on E-11 and the checklist row. */
export const RefreshAttemptChecklists = defineCommand({
  name: 'vetting.RefreshAttemptChecklists',
  input: z.object({ attemptId: z.uuid() }),
  output: z.object({ refreshed: z.boolean() }),
  consequential: false,
  errors: [],
  authorize: system,
  handler: async (ctx, input) => {
    const attempt = await getAttempt(ctx.tx, input.attemptId);
    if (!attempt) return ok({ refreshed: false });
    await refreshOpenChecklists(ctx, attempt.practitionerId);
    return ok({ refreshed: true });
  },
});

/** `quality.review.rework_requested` on a qualification brief: an invariant breach (rework cap 0) → dead letter + alert. */
export const RejectQualificationRework = defineCommand({
  name: 'vetting.RejectQualificationRework',
  input: z.object({ briefId: z.uuid(), reviewId: z.uuid(), practitionerId: z.uuid().nullable() }),
  output: z.object({ ignored: z.boolean() }),
  consequential: false,
  errors: errorsOf('reworkOnQualification'),
  authorize: system,
  handler: async (ctx, input) => {
    const located = input.practitionerId === null ? null : await locateAttempt(ctx, { practitionerId: input.practitionerId, briefId: input.briefId });
    return located === null ? ok({ ignored: true }) : vfail('reworkOnQualification', { briefId: input.briefId, reviewId: input.reviewId, attemptId: located.attemptId });
  },
});

/** `profile.practitioner.closed` → open applications withdrawn and open attempts withdrawn (time paid). */
export const WithdrawPractitionerApplications = defineCommand({
  name: 'vetting.WithdrawPractitionerApplications',
  input: z.object({ practitionerId: z.uuid() }),
  output: z.object({ applications: z.number().int(), attempts: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: system,
  handler: async (ctx, input) => {
    const apps = (await listApplicationsOf(ctx.tx, input.practitionerId, true));
    const attempts = await listAttemptsOpen(ctx, input.practitionerId);
    await ctx.asWriter('vetting', async (w) => {
      for (const a of apps) {
        if (a.slaClockId !== null) await stopClockIfOpen(w, a.slaClockId, 'withdrawn', ctx.actor);
        await updateApplication(w, a.id, { status: 'withdrawn', withdrawnAt: ctx.now });
        await appendEvent(w, { applicationId: a.id, kind: 'withdrawn', occurredAt: ctx.now, facts: { by: 'system' } });
        const e = await ctx.emit(VettingApplicationWithdrawn, { application_id: a.id, by: 'system' }, { aggregateId: a.id, subjectPractitionerId: a.practitionerId });
        if (!e.ok) throw new Error(e.error.code);
      }
      for (const t of attempts) {
        await updateAttempt(w, t.id, { status: 'withdrawn', countsTowardLimit: false });
        const e = await ctx.emit(VettingQualificationAttemptWithdrawn, { attempt_id: t.id, counts_toward_limit: false }, { aggregateId: t.id, subjectPractitionerId: t.practitionerId });
        if (!e.ok) throw new Error(e.error.code);
      }
    });
    return ok({ applications: apps.length, attempts: attempts.length });
  },
});

async function listAttemptsOpen(ctx: { tx: Parameters<typeof attemptsDue>[0] }, practitionerId: string) {
  return listAttempts(ctx.tx, { practitionerId, statuses: ['in_progress'] });
}

/** `platform.file.scanned` for an information-request upload: audited so A-03 lists it once clean. */
export const RecordRequestedFileScan = defineCommand({
  name: 'vetting.RecordRequestedFileScan',
  input: z.object({ fileId: z.uuid(), ownerId: z.uuid(), result: z.enum(['clean', 'blocked']) }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  errors: [],
  authorize: system,
  handler: async (ctx, input) => {
    await ctx.asWriter('vetting', () => ctx.recordAudit({ action: 'upload', objectType: 'information_request_file', objectId: input.fileId, details: { owner_id: input.ownerId, result: input.result } }));
    return ok({ recorded: true });
  },
});

/**
 * EraseApplicantTexts (registered eraser, 35 R-123) on `iam.account_deletion.completed`: legal hold first (held →
 * a `held` receipt), else open applications withdrawn, texts, notes, AI summaries and screening files erased (counts,
 * outcomes, bands and DR IDs kept) and one `account_deletion` receipt for the closure.
 */
export const EraseApplicantTexts = defineCommand({
  name: 'vetting.EraseApplicantTexts',
  input: z.object({ practitionerId: z.uuid(), closureId: z.uuid() }),
  output: z.object({ status: z.enum(['executed', 'held']), rows: z.number().int(), objects: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, ['vetting.on_account_deletion_completed', 'vetting.erase_applicant_texts']),
  handler: async (ctx, input) => {
    if (await isUnderLegalHold(ctx.tx, 'practitioner', input.practitionerId)) {
      await ctx.asWriter('vetting', (w) => recordDeletionReceipt(w, { kind: 'account_deletion', ids: [input.closureId], status: 'held', practitionerId: input.practitionerId, rowCount: 0, objectCount: 0, practitionerVisible: false }));
      return ok({ status: 'held' as const, rows: 0, objects: 0 });
    }
    const apps = await listApplicationsOf(ctx.tx, input.practitionerId);
    const files = await screeningFilesOf(ctx.tx, input.practitionerId);
    const deleted = await asRetention(ctx.tx, async (r) => {
      const texts = await deleteTextsOf(r, input.practitionerId, null);
      const evidence = await deleteApplicationEvidence(r, apps.map((a) => a.id));
      return [...texts, ...evidence.notes, ...evidence.summaries];
    });
    const objects = await ctx.asWriter('vetting', async (w) => {
      let n = 0;
      for (const a of apps.filter((x) => x.status === 'in_progress' || x.status === 'under_review' || x.status === 'information_requested')) {
        if (a.slaClockId !== null) await stopClockIfOpen(w, a.slaClockId, 'withdrawn', ctx.actor);
        await updateApplication(w, a.id, { status: 'withdrawn', withdrawnAt: ctx.now });
      }
      for (const f of files) {
        for (const id of [f.transcriptFileId, f.recordingFileId]) if (id !== null) { await requestFileDeletion(w, id, 'account_deletion'); n += 1; }
        if (f.recordingFileId !== null) await clearRecording(w, f.conversationId, ctx.now);
      }
      await recordDeletionReceipt(w, { kind: 'account_deletion', ids: [input.closureId, ...deleted], status: 'executed', practitionerId: input.practitionerId, rowCount: deleted.length, objectCount: n, practitionerVisible: false });
      return n;
    });
    return ok({ status: 'executed' as const, rows: deleted.length, objects });
  },
});

export const PURGE_INTENTS_JOB = 'vetting.purge_application_intents';
export const PurgeApplicationIntents = defineCommand({
  name: 'vetting.PurgeApplicationIntents',
  input: z.object({ batchSize: z.number().int().min(1).max(1000).default(500) }),
  output: z.object({ deleted: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, [PURGE_INTENTS_JOB]),
  handler: async (ctx, input) => {
    const ids = await asRetention(ctx.tx, (r) => deleteExpiredIntents(r, ctx.now, input.batchSize));
    if (ids.length > 0) await asRetention(ctx.tx, (r) => recordDeletionReceipt(r, { kind: 'retention', ids, status: 'executed', practitionerId: null, rowCount: ids.length, objectCount: 0, practitionerVisible: false }));
    return ok({ deleted: ids.length });
  },
});

export const REFRESH_NIGHTLY_JOB = 'vetting.refresh_checklists_nightly';
export const RefreshChecklistsNightly = defineCommand({
  name: 'vetting.RefreshChecklistsNightly',
  input: z.object({ limit: z.number().int().min(1).max(5000).default(1000) }),
  output: z.object({ refreshed: z.number().int(), failed: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, [REFRESH_NIGHTLY_JOB]),
  handler: async (ctx, input) => {
    const apps = await listApplicationsWhere(ctx.tx, { statuses: ['in_progress', 'under_review'], limit: input.limit });
    let refreshed = 0;
    let failed = 0;
    for (const app of apps) {
      const r = await inSavepoint(ctx, () => applyChecklist(ctx, app));
      if (r.ok) refreshed += 1;
      else failed += 1;
    }
    return ok({ refreshed, failed });
  },
});

export const RECONCILE_CLOCKS_JOB = 'vetting.reconcile_application_clocks';
/** VET-11: every `under_review` application has a running clock, every `information_requested` one a paused clock. Never auto-corrects. */
export const ReconcileApplicationClocks = defineCommand({
  name: 'vetting.ReconcileApplicationClocks',
  input: z.object({ limit: z.number().int().min(1).max(5000).default(2000) }),
  output: z.object({ checked: z.number().int(), mismatches: z.array(z.object({ applicationId: z.uuid(), status: z.string(), clock: z.string() })) }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, [RECONCILE_CLOCKS_JOB]),
  handler: async (ctx, input) => {
    const apps = await listApplicationsWhere(ctx.tx, { statuses: ['under_review', 'information_requested'], limit: input.limit });
    const mismatches: { applicationId: string; status: string; clock: string }[] = [];
    for (const app of apps) {
      // The derived state (this module's own record of what it asked the clock to do) and, where readable, 26's.
      const derived = await applicationClock(ctx.tx, app);
      const clock = app.slaClockId ? await readClock(ctx.tx, app.slaClockId) : null;
      const expected = app.status === 'under_review' ? ['running', 'breached'] : ['paused'];
      const actual = clock?.status ?? derived.state;
      if (app.slaClockId === null || !expected.includes(actual)) mismatches.push({ applicationId: app.id, status: app.status, clock: actual });
    }
    return ok({ checked: apps.length, mismatches });
  },
});

export const GRADER_HANDOVER_JOB = 'vetting.grader_handover';
/** Graded attempts without a result after `vetting.grader_handover_hours` go to the staff results queue (grader cleared). */
export const HandOverGrading = defineCommand({
  name: 'vetting.HandOverGrading',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ handedOver: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, [GRADER_HANDOVER_JOB]),
  handler: async (ctx, input) => {
    const hours = await readNumber(ctx, 'vetting.grader_handover_hours');
    if (!hours.ok) return hours;
    const due = (await attemptsDue(ctx.tx, 'handover', addHoursToInstant(ctx.now, -hours.value), input.batchSize)).filter((a) => a.graderId !== null);
    await ctx.asWriter('vetting', async (w) => {
      for (const a of due) await updateAttempt(w, a.id, { graderId: null });
    });
    return ok({ handedOver: due.length });
  },
});

export const REDACT_JOB = 'vetting.redact_decided_applications';
/** D-08 (provisional, R-132): reasoning on non-admitted applicants erased after `vetting.application_retention_days`. */
export const RedactDecidedApplications = defineCommand({
  name: 'vetting.RedactDecidedApplications',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ redacted: z.number().int(), held: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, [REDACT_JOB]),
  handler: async (ctx, input) => {
    const days = await readNumber(ctx, 'vetting.application_retention_days');
    if (!days.ok) return days;
    const due = await decidedBefore(ctx.tx, addDaysToInstant(ctx.now, -days.value), input.batchSize);
    let redacted = 0;
    let held = 0;
    for (const app of due) {
      if ((await isUnderLegalHold(ctx.tx, 'practitioner', app.practitionerId)) || (await isUnderLegalHold(ctx.tx, 'object', app.id))) {
        held += 1;
        continue;
      }
      const ids = await asRetention(ctx.tx, async (r) => [...(await deleteDecisionTexts(r, app.id)), ...Object.values(await deleteApplicationEvidence(r, [app.id])).flat()]);
      await asRetention(ctx.tx, (r) => recordDeletionReceipt(r, { kind: 'retention', ids: ids.length > 0 ? ids : [app.id], status: 'executed', practitionerId: app.practitionerId, rowCount: ids.length, objectCount: 0, practitionerVisible: true }));
      redacted += 1;
    }
    return ok({ redacted, held });
  },
});

export const DELETE_RECORDINGS_JOB = 'vetting.delete_screening_recordings';
/** C15 (VET-14): recordings deleted on or before `recording_delete_on`, legal hold first, with a receipt each. */
export const DeleteScreeningRecordings = defineCommand({
  name: 'vetting.DeleteScreeningRecordings',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ deleted: z.number().int(), deferred: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, [DELETE_RECORDINGS_JOB]),
  handler: async (ctx, input) => {
    const due = await recordingsDue(ctx.tx, utcDate(ctx.now), input.batchSize);
    let deleted = 0;
    let deferred = 0;
    await ctx.asWriter('vetting', async (w) => {
      for (const r of due) {
        const outcome = await requestFileDeletion(w, r.recordingFileId, 'retention');
        if (outcome === 'deferred') {
          deferred += 1;
          continue;
        }
        await clearRecording(w, r.id, ctx.now);
        await recordDeletionReceipt(w, { kind: 'retention', ids: [r.recordingFileId], status: 'executed', practitionerId: null, rowCount: 1, objectCount: 1, practitionerVisible: false });
        deleted += 1;
      }
    });
    return ok({ deleted, deferred });
  },
});

export const REEVALUATE_JOB = 'vetting.reevaluate_jurisdiction';
/** `vetting.jurisdiction.eligibility_changed` → open applications from that country get `blocked_reason` set or cleared. */
export const ReevaluateJurisdiction = defineCommand({
  name: 'vetting.ReevaluateJurisdiction',
  input: z.object({ countryCode: z.string().regex(/^[A-Z]{2}$/), limit: z.number().int().min(1).max(5000).default(1000) }),
  output: z.object({ blocked: z.number().int(), cleared: z.number().int(), drafted: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, [REEVALUATE_JOB, 'vetting.on_eligibility_changed']),
  handler: async (ctx, input) => {
    const rows = await currentEligibility(ctx.tx, input.countryCode);
    const answer = resolveEligibility(rows, input.countryCode, null);
    const apps = await listApplicationsWhere(ctx.tx, { statuses: ['in_progress', 'under_review', 'information_requested'], limit: input.limit });
    let blocked = 0;
    let cleared = 0;
    let drafted = 0;
    for (const app of apps) {
      // The residence country is 11's `GetIdentitySummary` (11 §5.2, published for 12). The local
      // `GetReusableSteps` copy this replaces invented a `residenceCountryCode` on 11's step facts and wrapped
      // 11's array in an object, so the answer never parsed and this job skipped every application: a
      // jurisdiction that stopped being eligible blocked nobody.
      const identity = await callUpstream(ctx.query, ctx.tx, GetIdentitySummary, { practitionerId: app.practitionerId });
      if (!identity.available || identity.value.residenceCountry !== input.countryCode) continue;
      const shouldBlock = answer.listed && answer.eligibility !== 'eligible';
      if (shouldBlock && app.blockedReason === null) {
        await ctx.asWriter('vetting', (w) => updateApplication(w, app.id, { blockedReason: 'jurisdiction' }));
        blocked += 1;
      } else if (!shouldBlock && app.blockedReason === 'jurisdiction') {
        await ctx.asWriter('vetting', (w) => updateApplication(w, app.id, { blockedReason: null }));
        cleared += 1;
      }
      if (shouldBlock && app.status === 'under_review') {
        const d = await proposeEligibilityDraft(ctx, app.id, input.countryCode);
        if (d.ok && d.value.drafted) drafted += 1;
      }
    }
    return ok({ blocked, cleared, drafted });
  },
});
