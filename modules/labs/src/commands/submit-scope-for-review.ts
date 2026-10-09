/**
 * `labs.SubmitScopeForReview` (13 §5.1.2, §4.2 item 5): every step complete (checklist of missing items otherwise),
 * scope `submitted`; starts `SLA-SOW-DRAFT` (first submission) or resumes it (after a return); event.
 */
import { LabsProjectScopeSubmitted } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { missingForStep, scopeCanSubmit, scopeStepSchemas } from '../domain/scope';
import { lastPauseDecision, resumeClock, startClock } from '../infra/clocks';
import { getScope, listSteps, moveScope } from '../infra/projects-repo';
import { isLabMember, labCan, numberParam, tid, userOf } from './_shared';

export const SubmitScopeForReview = defineCommand({
  name: 'labs.SubmitScopeForReview',
  input: z.object({ scopeId: z.uuid() }),
  output: z.object({ scopeId: z.uuid(), status: z.literal('submitted') }),
  consequential: false,
  errors: labsCodes('SCOPE_INCOMPLETE', 'INVALID_TRANSITION'),
  authorize: (actor) => isLabMember(actor),
  handler: async (ctx, input) => {
    const scope = await getScope(ctx.tx, input.scopeId);
    if (!scope || scope.labOrgId !== ctx.actor.labOrgId) return labsFail('NOT_FOUND');
    if (!(await labCan(ctx.tx, scope.labOrgId, 'projects:write', scope.projectId))) return labsFail('FORBIDDEN');
    if (!scopeCanSubmit(scope.status)) return labsFail('INVALID_TRANSITION', { status: scope.status });
    const steps = await listSteps(ctx.tx, scope.id);
    const missing = steps.flatMap((s) => {
      const parsed = scopeStepSchemas[s.stepKey].safeParse(s.answers);
      return parsed.success ? missingForStep(s.stepKey, parsed.data as never) : [`${s.stepKey}.invalid`];
    });
    if (missing.length > 0) return labsFail('SCOPE_INCOMPLETE', { missing });
    const days = await numberParam(ctx, 'labs.sow_draft_business_days');
    if (!days.ok) return days;
    const pauseDecision = scope.slaClockId !== null && scope.status === 'returned' ? await lastPauseDecision(ctx.tx, scope.slaClockId) : null;
    return ctx.asWriter('labs', async (w) => {
      let clockId = scope.slaClockId;
      if (clockId === null) {
        const started = await startClock(w, {
          clockCode: 'SLA-SOW-DRAFT', subjectType: 'project_scope', subjectId: scope.id, targetValue: days.value.value, parameterVersionRef: days.value.versionRef,
          labOrgId: scope.labOrgId, actorKind: 'lab_member', actorId: ctx.actor.userId, correlationId: ctx.actor.correlationId,
        });
        if (!started.ok) return started;
        clockId = started.value.clockId;
      } else if (scope.status === 'returned' && pauseDecision !== null) {
        // [decided in build] the return paused the clock under its DR (CLOCK/pause, waiting_on_lab); the lab's
        // resubmission ends that wait, so the resume cites the same DR rather than inventing a decision.
        const resumed = await resumeClock(w, clockId, pauseDecision, { kind: 'lab_member', id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
        if (!resumed.ok) return resumed;
      }
      if (!(await moveScope(w, scope.id, ['draft', 'returned'], { status: 'submitted', submitted: true, submittedBy: userOf(ctx.actor), slaClockId: clockId }))) return labsFail('INVALID_TRANSITION');
      const emitted = await ctx.emit(LabsProjectScopeSubmitted, { scope_id: tid('scp', scope.id), project_id: tid('prj', scope.projectId), sla_clock_id: clockId }, { aggregateId: scope.id, tenantId: scope.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'project_scope', objectId: scope.id, labOrgId: scope.labOrgId, projectId: scope.projectId, details: { status: 'submitted' } });
      return ok({ scopeId: scope.id, status: 'submitted' as const });
    });
  },
});
