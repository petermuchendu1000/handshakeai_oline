/**
 * vetting.AssignApplication (12 §5.1; A-02, A-03). Self-claim with `applications:decide`, or assign another reviewer
 * with `applications:assign`; the assignee must be field-scoped and unconflicted (checked as the assignee's own
 * claim for self-assignment; for others, 18's exclusions). Non-consequential; audited.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getApplication, updateApplication } from '../infra/applications-repo';
import { caseExclusions, conflictCheck, errorsOf, isStaffWith, staffCan, vfail } from './support';

export const AssignApplication = defineCommand({
  name: 'vetting.AssignApplication',
  input: z.object({ applicationId: z.uuid(), assigneeId: z.uuid().nullable(), lockVersion: z.number().int().optional() }),
  output: z.object({ applicationId: z.uuid(), assignedTo: z.uuid().nullable() }),
  consequential: false,
  errors: errorsOf('assigneeNotFieldQualified', 'actorExcludedByConflict', 'invalidState', 'notFound', 'dependencyUnavailable'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'ts_lead']) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId);
    if (!app) return vfail('notFound');
    const self = input.assigneeId === ctx.actor.userId;
    if (input.assigneeId !== null && ctx.actor.kind === 'staff') {
      if (self) {
        if (!(await staffCan(ctx, 'applications:decide', app.fieldId))) return vfail('assigneeNotFieldQualified');
        const c = await conflictCheck(ctx, app.id, app.practitionerId);
        if (!c.ok) return c;
        if (c.value.excluded) return vfail('actorExcludedByConflict');
      } else {
        if (!(await staffCan(ctx, 'applications:assign', app.fieldId))) return vfail('assigneeNotFieldQualified', { reason: 'assigner_scope' });
        // The whole set, not just the assigner's own rows: the question is whether the ASSIGNEE is excluded.
        // Recomputed first, so an applicant who also holds a staff grant cannot be assigned to their own case
        // (`is_subject`, 12 §10.2) and a declared conflict reaches the assignment.
        const ex = await caseExclusions(ctx, 'application', app.id, app.practitionerId);
        if (!ex.ok) return ex;
        if (ex.value.some((e) => e.userId === input.assigneeId)) return vfail('actorExcludedByConflict');
      }
    }
    return ctx.asWriter('vetting', async (w) => {
      const moved = await updateApplication(w, app.id, { assignedTo: input.assigneeId }, input.lockVersion);
      if (!moved) return vfail('invalidState', { reason: 'lock_version' });
      await ctx.recordAudit({ action: 'edit', objectType: 'application', objectId: app.id, subjectPractitionerId: app.practitionerId, details: { assigned: input.assigneeId !== null, self } });
      return ok({ applicationId: app.id, assignedTo: input.assigneeId });
    });
  },
});
