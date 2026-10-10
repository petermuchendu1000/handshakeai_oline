/** `labs.ResumeProject` (13 §5.1.2, §3.5): overlay off; DR `ENG-TERMS/client_resume`; `resume` notices; `labs.project.resumed`. */
import { LabsProjectResumed } from '@pantheons/contracts/labs';
import { defineCommand, ok, secondsBetween, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { listEngagementsForProject } from '../infra/engagements-repo';
import { clearPause, getProject, insertPhaseChange } from '../infra/projects-repo';
import { actorKindOf, isLabOrStaff, requireAccess, tid } from './_shared';
import { issueInternalNotice } from './_notices';
import { staffingCounts } from './_staffing';

export const ResumeProject = defineCommand({
  name: 'labs.ResumeProject',
  input: z.object({ projectId: z.uuid(), reasoning: z.string().trim().min(10).max(4000), noticeWhy: z.string().trim().min(10).max(2000) }),
  output: z.object({ projectId: z.uuid(), pausedSeconds: z.number().int().nonnegative(), noticeIds: z.array(z.uuid()) }),
  consequential: true,
  reasonFamily: 'ENG-TERMS',
  errors: labsCodes('NOT_PAUSED'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const project = await getProject(ctx.tx, input.projectId);
    if (!project) return labsFail('NOT_FOUND');
    const access = await requireAccess(ctx, { lab: 'project_pauses:write', staff: 'project_pauses:write' }, project.labOrgId, project.id);
    if (!access.ok) return access;
    if (!project.isPaused) return labsFail('NOT_PAUSED');
    const engagements = (await listEngagementsForProject(ctx.tx, project.id)).filter((e) => e.status === 'open' || e.status === 'closed');
    const counts = await staffingCounts(ctx, engagements);
    if (!counts.ok) return counts;
    return ctx.asWriter('labs', async (w) => {
      const dr = await ctx.recordDecision({ action: 'ENG-TERMS/client_resume', reasonCode: 'ENG-TERMS/client_resume', reasoning: input.reasoning, subject: { type: 'project', id: project.id }, labOrgId: project.labOrgId, commitments: ['C2'] });
      if (!dr.ok) return dr;
      // Every decision-record column in the schema is `uuid`, and the outbox envelope's `decision_record_id` is
      // cast `::uuid` as well, so the id reaches SQL in database form. The typed id (`dcr_…`) would raise
      // `invalid input syntax for type uuid`, abort the transaction, and then be reported as the abort (`25P02`)
      // rather than the type error.
      const decisionRecordId = toUuid(dr.value.decisionRecordId);
      const cleared = await clearPause(w, project.id);
      if (!cleared) return labsFail('NOT_PAUSED');
      await insertPhaseChange(w, { labOrgId: project.labOrgId, projectId: project.id, changeKind: 'resume', fromPhase: project.phase, toPhase: null, cause: 'command', causeEventId: null, reasonCode: 'ENG-TERMS/client_resume', decisionRecordId, actorKind: actorKindOf(ctx.actor), recordedBy: ctx.actor.userId });
      const noticeIds: string[] = [];
      for (const e of engagements) {
        const c = counts.value.get(e.id);
        if (!c || c.activePlacements === 0) continue;
        const n = await issueInternalNotice(ctx, w, {
          labOrgId: project.labOrgId, engagementId: e.id, timeZone: e.timeZone, noticeType: 'resume', title: 'Work resumes',
          whatChanges: `New briefs are issued again from ${ctx.now.slice(0, 10)}.`, why: input.noticeWhy, options: ['accept', 'ask_question'], effectiveAt: ctx.now,
          requiresAcknowledgement: false, decisionRecordId, recipientCount: c.activePlacements,
        });
        if (!n.ok) return n;
        noticeIds.push(n.value.noticeId);
      }
      const pausedSeconds = Math.max(0, Math.round(secondsBetween(cleared.pausedAt, ctx.now)));
      const emitted = await ctx.emit(LabsProjectResumed, { project_id: tid('prj', project.id), paused_seconds: pausedSeconds }, { aggregateId: project.id, tenantId: project.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'project', objectId: project.id, labOrgId: project.labOrgId, projectId: project.id, decisionRecordId, clientVisibility: 'visible', details: { resumed: true } });
      return ok({ projectId: project.id, pausedSeconds, noticeIds });
    });
  },
});
