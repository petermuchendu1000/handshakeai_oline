/**
 * record.ProposeRecordDescription (19 §3.2, §4.2; C11, C13): a delivery lead proposes the NDA-safe description of a
 * client engagement under the SOW Record clause. The lint refuses client names unless named credit is allowed,
 * banned words and unverifiable claims; named credit needs the lab's disclosure to be `permitted` (D-74). The
 * client has `C11.description_approval_business_days` to answer; otherwise the sector default stays.
 */
import { RecordDescriptionProposed } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { addBusinessDays, dayOf } from '../domain/calendar';
import { RECORD_ERRORS } from '../domain/errors';
import { lintDescription } from '../domain/sharing';
import { staffCan } from '../infra/authz';
import { findPendingProposal, insertDescription, nextDescriptionVersion } from '../infra/entries';
import { engagementTerms } from './_ops/descriptions';
import { fail, isStaffWith, param, typed } from './_support';

export const ProposeRecordDescription = defineCommand({
  name: 'record.ProposeRecordDescription',
  input: z.object({
    engagementId: z.uuid(),
    title: z.string().trim().min(10).max(140),
    scopeNote: z.string().trim().max(400).nullable().default(null),
    namedCreditAllowed: z.boolean().default(false),
    clientDisplayName: z.string().trim().min(1).max(200).nullable().default(null),
  }),
  output: z.object({ descriptionId: z.uuid(), approvalDueOn: z.string() }),
  consequential: false,
  errors: ['RECORD.DESCRIPTION_LINT_FAILED', 'RECORD.NAMED_CREDIT_NOT_PERMITTED', 'RECORD.PROPOSAL_PENDING', 'RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const terms = await engagementTerms(ctx, input.engagementId);
    if (!terms.ok) return terms;
    const t = terms.value;
    if (!(await staffCan(ctx.tx, 'record_descriptions:write', t.labOrgId))) return fail({ code: 'RECORD.FORBIDDEN', category: 'forbidden' });
    if (input.namedCreditAllowed && (t.clientNameDisclosure !== 'permitted' || input.clientDisplayName === null)) return fail(RECORD_ERRORS.namedCreditNotPermitted);
    const findings = lintDescription({ title: input.title, scopeNote: input.scopeNote, namedCreditAllowed: input.namedCreditAllowed, clientNames: t.clientNames });
    if (findings.length > 0) return fail({ ...RECORD_ERRORS.descriptionLintFailed, details: { findings } });
    const days = await param(ctx, 'C11.description_approval_business_days');
    if (!days.ok) return days;
    const due = addBusinessDays(dayOf(ctx.now), days.value);
    return ctx.asWriter('record', async (w) => {
      if (await findPendingProposal(w, input.engagementId)) return fail(RECORD_ERRORS.proposalPending);
      const d = await insertDescription(w, {
        labOrgId: t.labOrgId,
        engagementId: input.engagementId,
        versionNo: await nextDescriptionVersion(w, t.labOrgId, input.engagementId),
        kind: 'client_description',
        status: 'proposed',
        title: input.title,
        sectorLabel: t.sectorLabel,
        scopeNote: input.scopeNote,
        namedCreditAllowed: input.namedCreditAllowed,
        clientDisplayName: input.namedCreditAllowed ? input.clientDisplayName : null,
        proposedByUserId: ctx.actor.userId,
        approvalDueOn: due,
      });
      const emitted = await ctx.emit(
        RecordDescriptionProposed,
        { description_id: typed.description(d.id), engagement_id: typed.engagement(input.engagementId), approval_due_on: due },
        { aggregateId: d.id, tenantId: t.labOrgId },
      );
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'create', objectType: 'record_description', objectId: d.id, labOrgId: t.labOrgId });
      return ok({ descriptionId: d.id, approvalDueOn: due });
    });
  },
});
