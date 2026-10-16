/** quality.EndRefereeAssignment (16 §5.1, §3.14; A-12, A-07): ends an active assignment with a reason; DR `REFEREE/end_assignment`. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isDeliveryLead, isQaLead, staffCan } from '../infra/access';
import { endAssignment } from '../infra/referees';
import { guarded, q } from '../infra/sql';
import { plain, qfail, reasonIn, tid } from './common';

export const EndRefereeAssignment = defineCommand({
  name: 'quality.EndRefereeAssignment',
  input: z.object({ assignmentId: z.uuid(), reason: z.enum(['project_complete', 'referee_request', 'reassigned', 'conflict']), reasoning: z.string().trim().min(40).max(5000) }),
  output: z.object({ assignmentId: z.uuid(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'REFEREE',
  commitments: ['C10'],
  authorize: (actor) => isQaLead(actor) || isDeliveryLead(actor),
  handler: async (ctx, input) => {
    const rows = await ctx.asWriter('quality', (w) => q(w)<{ lab_org_id: string; practitioner_id: string; field_id: string; status: string; project_id: string }[]>`
      select lab_org_id, practitioner_id, field_id, status, project_id from quality.referee_assignments where id = ${input.assignmentId}`);
    const a = rows[0];
    if (!a || a.status !== 'active') return qfail('notFound');
    if (!(await staffCan(ctx.tx, 'quality:read', a.lab_org_id, a.field_id))) return qfail('notFound');
    const dr = await ctx.recordDecision({ action: 'REFEREE/end_assignment', reasonCode: reasonIn('REFEREE/end_assignment', input.reason), reasoning: input.reasoning, subject: { type: 'referee_assignment', id: tid('rfa', input.assignmentId) }, subjectPractitionerId: a.practitioner_id, labOrgId: a.lab_org_id, actorFieldId: a.field_id, commitments: ['C10'] });
    if (!dr.ok) return dr;
    return ctx.asWriter('quality', (w) =>
      guarded(w, async (sql) => ((await endAssignment(sql, input.assignmentId, input.reason, ctx.now, plain(dr.value.decisionRecordId))) ? ok({ assignmentId: input.assignmentId, decisionRecordId: plain(dr.value.decisionRecordId) }) : qfail('invalidTransition'))),
    );
  },
});
