/**
 * record.WithdrawNamedCredit (19 §3.2 approved → superseded; C13): a lab admin withdraws named credit. A new approved
 * version without the client name replaces the effective one, every owner opt-in is switched off and every entry is
 * superseded, so the name disappears from every link and the public page at once; old codes report "superseded".
 */
import { RecordDescriptionApproved } from '@pantheons/contracts/record';
import { defineCommand, hasStaffRole, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { labCan } from '../infra/authz';
import { clearClientNameForEngagement, decideDescription, findEffectiveDescription, insertDescription, nextDescriptionVersion } from '../infra/entries';
import { decide } from './_ops/decisions';
import { affectedEntries, rebindEntries } from './_ops/descriptions';
import { fail, isLabMember, typed } from './_support';

export const WithdrawNamedCredit = defineCommand({
  name: 'record.WithdrawNamedCredit',
  input: z.object({ engagementId: z.uuid() }),
  output: z.object({ descriptionId: z.uuid(), entriesSuperseded: z.number().int() }),
  consequential: true,
  reasonFamily: 'RECORD',
  commitments: ['C13'],
  errors: ['RECORD.NO_CHANGE'],
  authorize: (actor) => isLabMember(actor) && !hasStaffRole(actor, 'qa_lead'),
  handler: async (ctx, input) => {
    const labOrgId = ctx.actor.labOrgId as string;
    if (!(await labCan(ctx.tx, labOrgId, 'record_descriptions:approve'))) return fail({ code: 'RECORD.FORBIDDEN', category: 'forbidden' });
    const current = await ctx.asWriter('record', (w) => findEffectiveDescription(w, input.engagementId));
    if (!current || current.lab_org_id !== labOrgId) return fail(RECORD_ERRORS.notFound);
    if (!current.named_credit_allowed) return fail(RECORD_ERRORS.noChange);
    const affected = await affectedEntries(ctx, input.engagementId, () => true);
    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'RECORD/withdraw_named_credit',
        reasonCode: 'RECORD/client_withdrew_named_credit',
        reasoning: 'The client withdrew permission to be named on Practice Records for this engagement.',
        subject: { type: 'record_description', id: current.id },
        labOrgId,
        commitments: ['C13'],
      });
      if (!dr.ok) return dr;
      await decideDescription(w, current.id, null, 'superseded', { userId: null, drId: null });
      const next = await insertDescription(w, {
        labOrgId,
        engagementId: input.engagementId,
        versionNo: await nextDescriptionVersion(w, labOrgId, input.engagementId),
        kind: current.kind,
        status: 'approved',
        title: current.title,
        sectorLabel: current.sector_label,
        scopeNote: current.scope_note,
        namedCreditAllowed: false,
        clientDisplayName: null,
        proposedByUserId: ctx.actor.userId,
        decidedByUserId: ctx.actor.userId,
        decisionDrId: dr.value.decisionRecordId,
        approvalDueOn: null,
      });
      await clearClientNameForEngagement(w, input.engagementId);
      const n = await rebindEntries(ctx, w, affected, { descriptionId: next.id, reason: 'named_credit_changed', drId: dr.value.decisionRecordId });
      if (!n.ok) return n;
      const emitted = await ctx.emit(
        RecordDescriptionApproved,
        { description_id: typed.description(next.id), engagement_id: typed.engagement(input.engagementId), named_credit_allowed: false },
        { aggregateId: next.id, tenantId: labOrgId },
      );
      if (!emitted.ok) return emitted;
      return ok({ descriptionId: next.id, entriesSuperseded: n.value });
    });
  },
});
