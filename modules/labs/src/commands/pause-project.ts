/**
 * `labs.PauseProject` (13 §5.1.2, §3.5, §4.5; D-03, C2): the client pauses (or the delivery lead on the lab's written
 * instruction). Decide-by = pause + `C2.max_pause_business_days` on the contracting entity's calendar; DR
 * `ENG-TERMS/client_pause`; one `pause` notice per engagement with placements; `labs.project.paused`.
 */
import { LabsProjectPaused } from '@pantheons/contracts/labs';
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { PAUSE_REASONS } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { canPause } from '../domain/project';
import { addBusinessDays, contractingCalendarId } from '../infra/clocks';
import { listEngagementsForProject } from '../infra/engagements-repo';
import { getProject, insertPhaseChange, setPause } from '../infra/projects-repo';
import { actorKindOf, isLabOrStaff, numberParam, requireAccess, tid } from './_shared';
import { issueInternalNotice } from './_notices';
import { staffingCounts } from './_staffing';

export const PauseProject = defineCommand({
  name: 'labs.PauseProject',
  input: z.object({
    projectId: z.uuid(),
    pauseReason: z.enum(PAUSE_REASONS),
    expectedResumeOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    reasoning: z.string().trim().min(10).max(4000),
    /** Practitioner-visible "why" on the notice (E-25 lint applies on the page copy). */
    noticeWhy: z.string().trim().min(10).max(2000),
  }),
  output: z.object({ projectId: z.uuid(), pauseDecideByAt: z.string(), noticeIds: z.array(z.uuid()) }),
  consequential: true,
  reasonFamily: 'ENG-TERMS',
  errors: labsCodes('PAUSE_ALREADY_ACTIVE', 'PHASE_GUARD_FAILED'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const project = await getProject(ctx.tx, input.projectId);
    if (!project) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'project_pauses:write', staff: 'project_pauses:write' }, project.labOrgId, project.id);
    if (!access.ok) return access;
    const can = canPause(project.phase, project.isPaused);
    if (can === 'already_paused') return labsFail('PAUSE_ALREADY_ACTIVE');
    if (can === 'phase') return labsFail('PHASE_GUARD_FAILED', { phase: project.phase });
    const maxDays = await numberParam(ctx, 'C2.max_pause_business_days');
    if (!maxDays.ok) return maxDays;
    const calendar = await contractingCalendarId(ctx.tx);
    if (calendar === null) return labsFail('DEPENDENCY_UNAVAILABLE', { dependency: 'business_calendar' });
    const decideBy = await addBusinessDays(ctx.tx, calendar, ctx.now, maxDays.value.value);
    const engagements = (await listEngagementsForProject(ctx.tx, project.id)).filter((e) => e.status === 'open' || e.status === 'closed');
    const counts = await staffingCounts(ctx, engagements);
    if (!counts.ok) return counts;
    return ctx.asWriter('labs', async (w) => {
      const dr = await ctx.recordDecision({
        action: 'ENG-TERMS/client_pause', reasonCode: `ENG-TERMS/${input.pauseReason}`, reasoning: input.reasoning, subject: { type: 'project', id: project.id }, labOrgId: project.labOrgId, commitments: ['C2'],
        facts: { pause_decide_by_at: decideBy, max_pause_business_days: maxDays.value.value },
      });
      if (!dr.ok) return dr;
      // Every decision-record column in the schema is `uuid`, and the outbox envelope's `decision_record_id` is
      // cast `::uuid` as well, so the id reaches SQL in database form. The typed id (`dcr_…`) would raise
      // `invalid input syntax for type uuid`, abort the transaction, and then be reported as the abort (`25P02`)
      // rather than the type error.
      const decisionRecordId = toUuid(dr.value.decisionRecordId);
      if (!(await setPause(w, project.id, { pausedAt: ctx.now, reason: input.pauseReason, expectedResumeOn: input.expectedResumeOn, decideByAt: decideBy }))) return labsFail('PAUSE_ALREADY_ACTIVE');
      await insertPhaseChange(w, { labOrgId: project.labOrgId, projectId: project.id, changeKind: 'pause', fromPhase: project.phase, toPhase: null, cause: 'command', causeEventId: null, reasonCode: `ENG-TERMS/${input.pauseReason}`, decisionRecordId, actorKind: actorKindOf(ctx.actor), recordedBy: ctx.actor.userId });
      const noticeIds: string[] = [];
      for (const e of engagements) {
        const c = counts.value.get(e.id);
        if (!c || c.activePlacements === 0) continue;
        const n = await issueInternalNotice(ctx, w, {
          labOrgId: project.labOrgId, engagementId: e.id, timeZone: e.timeZone, noticeType: 'pause', title: 'Work is paused by the client',
          whatChanges: `No new briefs are issued from ${ctx.now.slice(0, 10)}. Briefs you already hold keep their time. A decision on resuming or ending is due by ${decideBy.slice(0, 10)}.`,
          why: input.noticeWhy, options: ['accept', 'ask_question'], effectiveAt: ctx.now, requiresAcknowledgement: true, decisionRecordId, recipientCount: c.activePlacements,
        });
        if (!n.ok) return n;
        noticeIds.push(n.value.noticeId);
      }
      const emitted = await ctx.emit(LabsProjectPaused, { project_id: tid('prj', project.id), pause_reason: input.pauseReason, pause_decide_by_at: decideBy }, { aggregateId: project.id, tenantId: project.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'project', objectId: project.id, labOrgId: project.labOrgId, projectId: project.id, decisionRecordId, clientVisibility: 'visible', details: { paused: input.pauseReason } });
      return ok({ projectId: project.id, pauseDecideByAt: decideBy, noticeIds });
    });
  },
});
