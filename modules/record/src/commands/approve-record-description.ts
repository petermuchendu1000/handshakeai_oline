/**
 * record.ApproveRecordDescription (19 §3.2, §4.2 item 3; C11, C13): a lab member holding
 * `record_descriptions:approve` approves a proposal. DR `RECORD/approve_description` with the lab actor; the previous
 * effective description is superseded; every final entry of the engagement is superseded onto the approved
 * description (pending entries become verifiable).
 */
import { RecordDescriptionApproved } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { labCan } from '../infra/authz';
import { decideDescription, findDescription, findEffectiveDescription } from '../infra/entries';
import { decide } from './_ops/decisions';
import { affectedEntries, rebindEntries } from './_ops/descriptions';
import { fail, isLabMember, typed } from './_support';

export const ApproveRecordDescription = defineCommand({
  name: 'record.ApproveRecordDescription',
  input: z.object({ descriptionId: z.uuid(), lockVersion: z.number().int().nonnegative() }),
  output: z.object({ descriptionId: z.uuid(), entriesSuperseded: z.number().int() }),
  consequential: true,
  reasonFamily: 'RECORD',
  commitments: ['C11', 'C13'],
  errors: ['RECORD.DESCRIPTION_NOT_PENDING', 'RECORD.CONFLICT'],
  authorize: isLabMember,
  handler: async (ctx, input) => {
    const d = await findDescription(ctx.tx, input.descriptionId);
    if (!d || d.lab_org_id !== ctx.actor.labOrgId) return fail(RECORD_ERRORS.notFound);
    if (!(await labCan(ctx.tx, d.lab_org_id, 'record_descriptions:approve'))) return fail({ code: 'RECORD.FORBIDDEN', category: 'forbidden' });
    if (d.status !== 'proposed') return fail(RECORD_ERRORS.descriptionNotPending);
    const affected = await affectedEntries(ctx, d.engagement_id, (e) => e.record_description_id !== d.id);
    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'RECORD/approve_description',
        reasonCode: 'RECORD/client_approved',
        reasoning: 'The client approved this Record description for the engagement under the SOW Record clause.',
        subject: { type: 'record_description', id: d.id },
        labOrgId: d.lab_org_id,
        commitments: ['C11', 'C13'],
      });
      if (!dr.ok) return dr;
      const previous = await findEffectiveDescription(w, d.engagement_id);
      if (previous) await decideDescription(w, previous.id, null, 'superseded', { userId: null, drId: null });
      if (!(await decideDescription(w, d.id, input.lockVersion, 'approved', { userId: ctx.actor.userId, drId: dr.value.decisionRecordId }))) return fail(RECORD_ERRORS.conflict);
      const n = await rebindEntries(ctx, w, affected, { descriptionId: d.id, reason: 'description_approved', drId: dr.value.decisionRecordId });
      if (!n.ok) return n;
      const emitted = await ctx.emit(
        RecordDescriptionApproved,
        { description_id: typed.description(d.id), engagement_id: typed.engagement(d.engagement_id), named_credit_allowed: d.named_credit_allowed },
        { aggregateId: d.id, tenantId: d.lab_org_id },
      );
      if (!emitted.ok) return emitted;
      return ok({ descriptionId: d.id, entriesSuperseded: n.value });
    });
  },
});
