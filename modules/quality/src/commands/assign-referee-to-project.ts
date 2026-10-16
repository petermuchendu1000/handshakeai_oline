/**
 * quality.AssignRefereeToProject (16 §5.1, §3.14; A-12, A-07): field-locked; an adjacent field needs the QA lead and
 * a reason of ≥ 20 characters (shown on E-27). DR `REFEREE/assign` or `REFEREE/assign_adjacent` (the manifest marks
 * the command consequential). A delivery lead may assign within the same field only.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isDeliveryLead, isQaLead, staffCan } from '../infra/access';
import { insertAssignment, qualificationById } from '../infra/referees';
import { guarded } from '../infra/sql';
import { plain, qfail, reasonIn, tid } from './common';

export const AssignRefereeToProject = defineCommand({
  name: 'quality.AssignRefereeToProject',
  input: z.object({ qualificationId: z.uuid(), labOrgId: z.uuid(), projectId: z.uuid(), projectFieldId: z.uuid(), engagementId: z.uuid().nullable().default(null), adjacentReason: z.string().trim().min(20).max(2000).optional(), reasoning: z.string().trim().min(40).max(5000) }),
  output: z.object({ assignmentId: z.uuid(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'REFEREE',
  commitments: ['C10'],
  errors: ['QUALITY.FIELD_MISMATCH'],
  authorize: (actor) => isQaLead(actor) || isDeliveryLead(actor),
  handler: async (ctx, input) => {
    const found = await ctx.asWriter('quality', (w) => qualificationById(w, input.qualificationId));
    if (!found || found.status !== 'active') return qfail('refereeNotQualified');
    const adjacent = found.fieldId !== input.projectFieldId;
    if (adjacent && (!isQaLead(ctx.actor) || !input.adjacentReason)) return qfail('fieldMismatch');
    if (!(await staffCan(ctx.tx, isQaLead(ctx.actor) ? 'quality:decide' : 'quality:read', input.labOrgId, found.fieldId))) return qfail('notFound');
    const dr = await ctx.recordDecision({ action: adjacent ? 'REFEREE/assign_adjacent' : 'REFEREE/assign', reasonCode: reasonIn('REFEREE/assign', adjacent ? 'adjacent_field' : 'field_match'), reasoning: input.reasoning, subject: { type: 'referee_qualification', id: tid('rfq', found.id) }, subjectPractitionerId: found.practitionerId, labOrgId: input.labOrgId, actorFieldId: found.fieldId, commitments: ['C10'] });
    if (!dr.ok) return dr;
    return ctx.asWriter('quality', (w) =>
      guarded(w, async (sql) => {
        const id = await insertAssignment(sql, { labOrgId: input.labOrgId, projectId: input.projectId, engagementId: input.engagementId, qualificationId: found.id, practitionerId: found.practitionerId, fieldId: adjacent ? input.projectFieldId : found.fieldId, isAdjacentField: adjacent, adjacentReason: input.adjacentReason ?? null, approvedByUserId: ctx.actor.userId as string, startedAt: ctx.now, decisionRecordId: plain(dr.value.decisionRecordId) });
        await ctx.recordAudit({ action: 'create', objectType: 'referee_assignment', objectId: id, labOrgId: input.labOrgId, projectId: input.projectId, clientVisibility: 'none' });
        return ok({ assignmentId: id, decisionRecordId: plain(dr.value.decisionRecordId) });
      }),
    );
  },
});
