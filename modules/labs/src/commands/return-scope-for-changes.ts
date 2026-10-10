/**
 * `labs.ReturnScopeForChanges` (13 §5.1.2, §3.3): `returned` with a reason; `SLA-SOW-DRAFT` paused for
 * `waiting_on_lab` under a DR (`CLOCK/pause`, 00 §12.2); `labs.project_scope.returned`.
 */
import { LabsProjectScopeReturned } from '@pantheons/contracts/labs';
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { scopeCanBeReturned } from '../domain/scope';
import { pauseClock } from '../infra/clocks';
import { getScope, moveScope } from '../infra/projects-repo';
import { isStaffWith, staffCan, tid } from './_shared';

export const ReturnScopeForChanges = defineCommand({
  name: 'labs.ReturnScopeForChanges',
  input: z.object({ scopeId: z.uuid(), reason: z.string().trim().min(10).max(2000) }),
  output: z.object({ scopeId: z.uuid(), status: z.literal('returned') }),
  consequential: true,
  reasonFamily: 'CLOCK',
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const scope = await getScope(ctx.tx, input.scopeId);
    if (!scope) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'projects:write', scope.labOrgId))) return labsFail('FORBIDDEN');
    if (!scopeCanBeReturned(scope.status)) return labsFail('INVALID_TRANSITION', { status: scope.status });
    return ctx.asWriter('labs', async (w) => {
      const dr = await ctx.recordDecision({
        action: 'CLOCK/pause', reasonCode: 'CLOCK/waiting_on_lab', reasoning: input.reason, subject: { type: 'project_scope', id: scope.id },
        labOrgId: scope.labOrgId, commitments: [],
      });
      if (!dr.ok) return dr;
      // Every decision-record column in the schema is `uuid`, and the outbox envelope's `decision_record_id` is
      // cast `::uuid` as well, so the id reaches SQL in database form. The typed id (`dcr_…`) would raise
      // `invalid input syntax for type uuid`, abort the transaction, and then be reported as the abort (`25P02`)
      // rather than the type error.
      const decisionRecordId = toUuid(dr.value.decisionRecordId);
      if (!(await moveScope(w, scope.id, ['submitted', 'in_review'], { status: 'returned', returnedReason: input.reason }))) return labsFail('INVALID_TRANSITION');
      if (scope.slaClockId) {
        const paused = await pauseClock(w, scope.slaClockId, 'waiting_on_lab', decisionRecordId, { kind: 'staff', id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
        if (!paused.ok) return paused;
      }
      const emitted = await ctx.emit(LabsProjectScopeReturned, { scope_id: tid('scp', scope.id), project_id: tid('prj', scope.projectId) }, { aggregateId: scope.id, tenantId: scope.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'project_scope', objectId: scope.id, labOrgId: scope.labOrgId, projectId: scope.projectId, decisionRecordId, details: { status: 'returned' } });
      return ok({ scopeId: scope.id, status: 'returned' as const });
    });
  },
});
