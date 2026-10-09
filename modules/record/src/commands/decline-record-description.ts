/**
 * record.DeclineRecordDescription (19 §3.2): the lab declines a proposal with a note (1–500 characters). DR
 * `RECORD/decline_description`; entries waiting on the proposal are resolved on the sector default and get codes.
 */
import { RecordDescriptionDeclined } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { labCan } from '../infra/authz';
import { decideDescription, findDescription, findEffectiveDescription } from '../infra/entries';
import { decide } from './_ops/decisions';
import { affectedEntries, rebindEntries } from './_ops/descriptions';
import { fail, isLabMember, typed } from './_support';

export const DeclineRecordDescription = defineCommand({
  name: 'record.DeclineRecordDescription',
  input: z.object({ descriptionId: z.uuid(), lockVersion: z.number().int().nonnegative(), declineNote: z.string().trim().max(500) }),
  output: z.object({ descriptionId: z.uuid(), entriesResolved: z.number().int() }),
  consequential: true,
  reasonFamily: 'RECORD',
  commitments: ['C11'],
  errors: ['RECORD.DESCRIPTION_NOT_PENDING', 'RECORD.DECLINE_NOTE_REQUIRED'],
  authorize: isLabMember,
  handler: async (ctx, input) => {
    if (input.declineNote.length < 1) return fail(RECORD_ERRORS.declineNoteRequired);
    const d = await findDescription(ctx.tx, input.descriptionId);
    if (!d || d.lab_org_id !== ctx.actor.labOrgId) return fail(RECORD_ERRORS.notFound);
    if (!(await labCan(ctx.tx, d.lab_org_id, 'record_descriptions:approve'))) return fail({ code: 'RECORD.FORBIDDEN', category: 'forbidden' });
    if (d.status !== 'proposed') return fail(RECORD_ERRORS.descriptionNotPending);
    const affected = await affectedEntries(ctx, d.engagement_id, (e) => e.description_state === 'pending_client');
    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'RECORD/decline_description',
        reasonCode: 'RECORD/client_declined',
        reasoning: 'The client declined the proposed Record description; entries stay on the sector default description.',
        subject: { type: 'record_description', id: d.id },
        labOrgId: d.lab_org_id,
        commitments: ['C11'],
      });
      if (!dr.ok) return dr;
      if (!(await decideDescription(w, d.id, input.lockVersion, 'declined', { userId: ctx.actor.userId, drId: dr.value.decisionRecordId, declineNote: input.declineNote }))) return fail(RECORD_ERRORS.conflict);
      const effective = await findEffectiveDescription(w, d.engagement_id);
      if (!effective) return fail(RECORD_ERRORS.notFound);
      const n = await rebindEntries(ctx, w, affected, { descriptionId: effective.id, reason: 'description_approved', drId: dr.value.decisionRecordId });
      if (!n.ok) return n;
      const emitted = await ctx.emit(
        RecordDescriptionDeclined,
        { description_id: typed.description(d.id), engagement_id: typed.engagement(d.engagement_id) },
        { aggregateId: d.id, tenantId: d.lab_org_id },
      );
      if (!emitted.ok) return emitted;
      return ok({ descriptionId: d.id, entriesResolved: n.value });
    });
  },
});
