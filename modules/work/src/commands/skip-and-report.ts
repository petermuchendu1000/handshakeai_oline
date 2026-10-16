/**
 * work.SkipBrief, work.ReportProblem, work.AcknowledgeProblemReport, work.ResolveProblemReport (15 §3.8, §4.8; W-01
 * skip sheet, W-08, W-05, A-07). Skipping and reporting are never scored and the time is paid (C1): the session
 * closes with its time, and nothing here feeds a score. Harmful content routes to welfare (C14); diagnostics never
 * include a screen capture (C9).
 */
import { defineCommand, fail, instantSchema, ok, webCryptoRandom } from '@pantheons/kernel';
import { z } from 'zod';
import { anchorSchema } from '../domain/brief-types/content';
import { WORK_ERRORS } from '../domain/errors';
import { SKIP_REASONS } from '../domain/machines';
import { BRIEF_HANDLINGS, briefTargetFor, briefTargetForResolution, CATEGORY_RULES, checkReport, REPORT_CATEGORIES, REPORT_RESOLUTIONS, ROUTE_ROLE } from '../domain/problem-reports';
import { addBusinessHours } from '../domain/time-corrections';
import { WorkBriefReported, WorkBriefSkipped, WorkProblemReportAcknowledged, WorkProblemReportResolved, WorkProblemReportSubmitted } from '../events';
import { deleteDraft, findBrief, freeSlot, updateBrief, slideBriefReservation } from '../infra/briefs';
import { refreshQueueCounts } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import { duplicateReporters, findReport, findReportByKey, insertReport, insertSkip, updateReport } from '../infra/records';
import { insertNote, openSessionOf } from '../infra/sessions';
import { sqlOf } from '@pantheons/db';
import {
  briefSessionContext,
  closeSession,
  failNotFound,
  failTransition,
  isPractitioner,
  isStaffWith,
  isSystemActor,
  noteHash,
  practitionerIdOf,
  returnBrief,
  typed,
  voidBrief,
  workLogParams,
} from './_shared';
import { slideReservation } from '../domain/reservation';

export const SkipBrief = defineCommand({
  name: 'work.SkipBrief',
  input: z.object({ briefId: z.uuid(), reasonCode: z.enum(SKIP_REASONS), note: z.string().trim().min(1).max(280).optional(), problemReportId: z.uuid().nullable().default(null) }),
  output: z.object({ briefId: z.uuid(), skipId: z.uuid(), loggedSeconds: z.number().int().nonnegative() }),
  consequential: false,
  errors: [WORK_ERRORS.invalidTransition.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const pid = practitionerIdOf(ctx);
    const visible = await findBrief(ctx.tx, input.briefId);
    if (!visible || visible.practitionerId !== pid) return failNotFound();
    const params = await workLogParams(ctx);
    if (!params.ok) return params;
    return ctx.asWriter('work', async (w) => {
      const brief = await findBrief(w, input.briefId, true);
      if (!brief) return failNotFound();
      if (brief.status !== 'in_progress') return failTransition(brief.status, 'skipped');
      const open = await openSessionOf(w, 'brief', brief.id);
      let total = 0;
      if (open) {
        const closed = await closeSession(ctx, w, params.value, open.id, 'skipped', { present: true, extra: await briefSessionContext(w, brief) });
        if (!closed.ok) return closed;
        total = closed.value.loggedSeconds + closed.value.addedSeconds + closed.value.outageCreditSeconds;
      }
      let noteSha: string | null = null;
      if (input.note) {
        const salt = webCryptoRandom.bytes(16);
        noteSha = await insertNote(w, pid, input.note, salt, await noteHash(input.note, salt));
      }
      const skipId = await insertSkip(w, { labOrgId: brief.labOrgId, briefId: brief.id, practitionerId: pid, reasonCode: input.reasonCode, noteSha256: noteSha, problemReportId: input.problemReportId, loggedSecondsAtSkip: total });
      const moved = await updateBrief(w, brief.id, ['in_progress'], { status: 'skipped' });
      if (!moved) return failTransition(brief.status, 'skipped');
      await freeSlot(w, brief.itemId);
      await deleteDraft(w, brief.id);
      const emitted = await ctx.emit(WorkBriefSkipped, { brief_id: typed.brief(brief.id), item_id: typed.item(brief.itemId), reason_code: input.reasonCode }, { aggregateId: brief.id, tenantId: brief.labOrgId, subjectPractitionerId: pid });
      if (!emitted.ok) return emitted;
      if (brief.engagementId) await refreshQueueCounts(w, brief.engagementId, ctx.now);
      return ok({ briefId: brief.id, skipId, loggedSeconds: total });
    });
  },
});

export const ReportProblem = defineCommand({
  name: 'work.ReportProblem',
  input: z.object({
    briefId: z.uuid(),
    category: z.enum(REPORT_CATEGORIES),
    anchor: anchorSchema.nullable().default(null),
    description: z.string().trim().max(2000).nullable().default(null),
    clauseId: z.uuid().nullable().default(null),
    attachmentFileId: z.uuid().nullable().default(null),
    handling: z.enum(BRIEF_HANDLINGS).nullable().default(null),
    consentShareTextWithLab: z.boolean().default(false),
    idempotencyKey: z.uuid(),
    clientReportedAt: instantSchema.nullable().default(null),
    asReferee: z.boolean().default(false),
  }),
  output: z.object({
    reportId: z.uuid(),
    ref: z.string(),
    route: z.string(),
    briefHandling: z.enum(BRIEF_HANDLINGS),
    briefStatus: z.string(),
    duplicates: z.number().int().nonnegative(),
    ackDueAt: z.string(),
    replayed: z.boolean(),
  }),
  consequential: false,
  /**
   * Its own natural key: `uq_problem_reports__idempotency_key` plus the `findReportByKey` replay below, and the
   * same contract reason as `work.SubmitBrief` — the output's `replayed` boolean tells the workspace the report
   * already existed, which a kernel replay of the first response could never report.
   */
  idempotency: 'handler',
  errors: [WORK_ERRORS.descriptionRequired.code, WORK_ERRORS.forbidden.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const pid = practitionerIdOf(ctx);
    const p = await readNumbers(ctx, ['work.problem_report_ack_business_hours']);
    if (!p.ok) return p;
    const replay = await findReportByKey(ctx.tx, input.idempotencyKey);
    if (replay) {
      if (replay.reporterPractitionerId !== pid) return failNotFound();
      const brief = await findBrief(ctx.tx, replay.briefId);
      return ok({
        reportId: replay.id,
        ref: replay.ref,
        route: replay.route,
        briefHandling: replay.briefHandling,
        briefStatus: brief?.status ?? 'unknown',
        duplicates: await duplicateReporters(ctx.tx, replay.itemId, pid),
        ackDueAt: addBusinessHours(replay.createdAt, p.value['work.problem_report_ack_business_hours']),
        replayed: true,
      });
    }
    const checked = checkReport({ category: input.category, description: input.description, clauseId: input.clauseId, handling: input.handling });
    if (!checked.ok) return fail({ ...WORK_ERRORS.descriptionRequired, details: { reason: checked.reason } });

    // The reporter holds the brief (author) or reviews its current submission (Referee, W-05).
    const own = await findBrief(ctx.tx, input.briefId);
    if (!input.asReferee && (!own || own.practitionerId !== pid)) return failNotFound();
    const params = await workLogParams(ctx);
    if (!params.ok) return params;

    return ctx.asWriter('work', async (w) => {
      const brief = await findBrief(w, input.briefId, true);
      if (!brief) return failNotFound();
      if (input.asReferee) {
        const reviewer = brief.currentSubmissionId
          ? await sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.can_review_submission(${brief.currentSubmissionId}::uuid) as ok`
          : [];
        if (!reviewer[0]?.ok) return fail(WORK_ERRORS.forbidden);
      }
      const rule = CATEGORY_RULES[input.category];
      const report = await insertReport(w, {
        labOrgId: brief.labOrgId,
        briefId: brief.id,
        itemId: brief.itemId,
        reporterPractitionerId: pid,
        reporterRole: input.asReferee ? 'referee' : 'author',
        category: input.category,
        route: rule.route,
        anchor: input.anchor,
        description: input.description,
        clauseId: input.clauseId,
        attachmentFileId: input.attachmentFileId,
        briefHandling: checked.handling,
        consentShareTextWithLab: input.consentShareTextWithLab,
        clientReportedAt: input.clientReportedAt,
        idempotencyKey: input.idempotencyKey,
      });
      const meta = { aggregateId: report.id, tenantId: brief.labOrgId, subjectPractitionerId: pid };
      const submitted = await ctx.emit(
        WorkProblemReportSubmitted,
        { report_id: typed.report(report.id), brief_id: typed.brief(brief.id), item_id: typed.item(brief.itemId), category: input.category, route: rule.route, brief_handling: checked.handling, is_protected: brief.protectedCategory !== null },
        meta,
      );
      if (!submitted.ok) return submitted;

      // Brief handling per category (§4.8): only an author's in-progress brief moves; time is paid either way.
      let status: string = brief.status;
      const target = input.asReferee || brief.status !== 'in_progress' ? null : briefTargetFor(checked.handling);
      if (target?.status === 'set_aside') {
        const open = await openSessionOf(w, 'brief', brief.id);
        if (open) {
          const closed = await closeSession(ctx, w, params.value, open.id, 'set_aside', { present: true, extra: await briefSessionContext(w, brief) });
          if (!closed.ok) return closed;
        }
        const moved = await updateBrief(w, brief.id, ['in_progress'], { status: 'set_aside' });
        if (!moved) return failTransition(brief.status, 'set_aside');
        status = 'set_aside';
        const reported = await ctx.emit(WorkBriefReported, { brief_id: typed.brief(brief.id), problem_report_id: typed.report(report.id), category: input.category }, { aggregateId: brief.id, tenantId: brief.labOrgId, subjectPractitionerId: pid });
        if (!reported.ok) return reported;
      } else if (target?.status === 'returned') {
        const returned = await returnBrief(ctx, w, brief, 'problem_resolved', true);
        if (!returned.ok) return returned;
        status = 'returned';
      }
      await ctx.recordAudit({ action: 'create', objectType: 'problem_report', objectId: report.id, objectRef: report.ref, labOrgId: brief.labOrgId, subjectPractitionerId: pid, details: { category: input.category, route: rule.route } });
      return ok({
        reportId: report.id,
        ref: report.ref,
        route: rule.route,
        briefHandling: checked.handling,
        briefStatus: status,
        duplicates: await duplicateReporters(w, brief.itemId, pid),
        ackDueAt: addBusinessHours(report.createdAt, p.value['work.problem_report_ack_business_hours']),
        replayed: false,
      });
    });
  },
});

/** Staff roles that work each route (15 §6.1 Acknowledge/Resolve row). */
const ROUTE_STAFF = ['delivery_lead', 'welfare_lead', 'support_agent', 'security_admin'] as const;

function staffOnRoute(actor: Parameters<typeof isStaffWith>[0], route: keyof typeof ROUTE_ROLE): boolean {
  const role = ROUTE_ROLE[route];
  // The delivery lead also works the routes that notify them (harmful content, personal data, accessibility).
  return isStaffWith(actor, [role as (typeof ROUTE_STAFF)[number]]) || isStaffWith(actor, ['delivery_lead']);
}

export const AcknowledgeProblemReport = defineCommand({
  name: 'work.AcknowledgeProblemReport',
  input: z.object({ reportId: z.uuid() }),
  output: z.object({ reportId: z.uuid(), status: z.literal('acknowledged') }),
  consequential: false,
  errors: [WORK_ERRORS.notOnRoute.code, WORK_ERRORS.invalidTransition.code],
  authorize: (actor) => isStaffWith(actor, ROUTE_STAFF),
  handler: async (ctx, input) => {
    const report = await findReport(ctx.tx, input.reportId);
    if (!report) return failNotFound();
    if (!staffOnRoute(ctx.actor, report.route)) return fail(WORK_ERRORS.notOnRoute);
    return ctx.asWriter('work', async (w) => {
      const updated = await updateReport(w, report.id, ['sent'], { status: 'acknowledged', acknowledgedBy: ctx.actor.userId as string });
      if (!updated) return failTransition(report.status, 'acknowledged');
      const role = (ctx.actor.staffRoles ?? []).find((r) => ROUTE_STAFF.includes(r as never)) ?? 'staff';
      const emitted = await ctx.emit(WorkProblemReportAcknowledged, { report_id: typed.report(report.id), acknowledged_by_role: role }, { aggregateId: report.id, tenantId: report.labOrgId, subjectPractitionerId: report.reporterPractitionerId, actorRole: role });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'problem_report', objectId: report.id, objectRef: report.ref, labOrgId: report.labOrgId, details: { status: 'acknowledged' } });
      return ok({ reportId: report.id, status: 'acknowledged' as const });
    });
  },
});

export const ResolveProblemReport = defineCommand({
  name: 'work.ResolveProblemReport',
  input: z.object({ reportId: z.uuid(), resolution: z.enum(REPORT_RESOLUTIONS), note: z.string().trim().min(1).max(1000).nullable().default(null), voidCause: z.enum(['broken_content', 'duplicate', 'personal_data', 'ops_decision']).default('broken_content') }),
  output: z.object({ reportId: z.uuid(), resolution: z.enum(REPORT_RESOLUTIONS), briefStatus: z.string() }),
  consequential: false,
  errors: [WORK_ERRORS.notOnRoute.code, WORK_ERRORS.invalidTransition.code, WORK_ERRORS.reasonRequired.code],
  authorize: (actor) => isStaffWith(actor, ROUTE_STAFF) || isSystemActor(actor),
  handler: async (ctx, input) => {
    const report = await findReport(ctx.tx, input.reportId);
    if (!report) return failNotFound();
    if (ctx.actor.kind === 'staff' && !staffOnRoute(ctx.actor, report.route)) return fail(WORK_ERRORS.notOnRoute);
    if (input.resolution !== 'no_action' && input.note === null) return fail(WORK_ERRORS.reasonRequired);
    const p = await readNumbers(ctx, ['work.reservation_window_minutes']);
    if (!p.ok) return p;
    return ctx.asWriter('work', async (w) => {
      const updated = await updateReport(w, report.id, ['sent', 'acknowledged'], { status: 'resolved', resolution: input.resolution, resolutionNote: input.note, ...(ctx.actor.userId ? { resolvedBy: ctx.actor.userId } : {}) });
      if (!updated) return failTransition(report.status, 'resolved');
      const brief = await findBrief(w, report.briefId, true);
      if (!brief) return failNotFound();
      let status: string = brief.status;
      if (brief.status === 'set_aside' && report.reporterRole === 'author') {
        const target = briefTargetForResolution(input.resolution);
        if (target?.status === 'voided') {
          const voided = await voidBrief(ctx, w, brief, input.voidCause, { problemReportId: report.id, freeTheSlot: true });
          if (!voided.ok) return voided;
          status = 'voided';
        } else if (target?.status === 'returned') {
          const returned = await returnBrief(ctx, w, brief, 'problem_resolved', false);
          if (!returned.ok) return returned;
          status = 'returned';
        } else if (input.resolution === 'fixed_continue') {
          // A fresh reservation window; OpenBrief reopens the brief with a new session (§3.3).
          await updateBrief(w, brief.id, ['set_aside'], { reserved_until: slideReservation(ctx.now, p.value['work.reservation_window_minutes']), last_activity_at: ctx.now });
          await slideBriefReservation(w, brief.id, ctx.now, slideReservation(ctx.now, p.value['work.reservation_window_minutes']));
        }
      }
      const emitted = await ctx.emit(WorkProblemReportResolved, { report_id: typed.report(report.id), resolution: input.resolution }, { aggregateId: report.id, tenantId: report.labOrgId, subjectPractitionerId: report.reporterPractitionerId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'problem_report', objectId: report.id, objectRef: report.ref, labOrgId: report.labOrgId, details: { status: 'resolved', resolution: input.resolution } });
      return ok({ reportId: report.id, resolution: input.resolution, briefStatus: status });
    });
  },
});
