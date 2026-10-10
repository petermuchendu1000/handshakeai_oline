/**
 * record.DeclineReferenceLetter (19 §3.7, §4.6 item 5): always a reason code, a sentence and an alternative
 * (`sector_only_letter` or `other_signer`). DR `RECORD/decline_letter` with review route `support` (no right is
 * removed); 17 accrues the signer's paid unit (R-111).
 */
import { RecordLetterDeclined } from '@pantheons/contracts/record';
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { ALTERNATIVES, DECLINE_REASON_CODES } from '../domain/letters';
import { findRequest, updateRequest } from '../infra/letters';
import { putText } from '../infra/sql';
import { decide } from './_ops/decisions';
import { fail, isPractitioner, typed } from './_support';

export const DeclineReferenceLetter = defineCommand({
  name: 'record.DeclineReferenceLetter',
  input: z.object({
    requestId: z.uuid(),
    reasonCode: z.enum(DECLINE_REASON_CODES).optional(),
    text: z.string().trim().max(2000).default(''),
    alternative: z.enum(ALTERNATIVES).optional(),
  }),
  output: z.object({ requestId: z.uuid() }),
  consequential: true,
  reasonFamily: 'RECORD',
  commitments: ['C11'],
  errors: ['RECORD.DECLINE_REASON_REQUIRED', 'RECORD.ALTERNATIVE_REQUIRED', 'RECORD.NOT_ASSIGNED_SIGNER'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    if (!input.reasonCode || input.text.length < 10) return fail(RECORD_ERRORS.declineReasonRequired);
    if (!input.alternative) return fail(RECORD_ERRORS.alternativeRequired);
    const r = await findRequest(ctx.tx, input.requestId);
    if (!r || r.signer_user_id !== ctx.actor.userId) return fail(RECORD_ERRORS.notAssignedSigner);
    if (r.status !== 'with_signer' && r.status !== 'drafting') return fail(RECORD_ERRORS.letterAlreadyDecided);
    const reasonCode = input.reasonCode;
    const alternative = input.alternative;
    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'RECORD/decline_letter',
        reasonCode: `RECORD/${reasonCode}`,
        reasoning: input.text.length >= 40 ? input.text : `${input.text} The practitioner is offered an alternative.`,
        subject: { type: 'reference_letter_request', id: r.id },
        subjectPractitionerId: r.practitioner_id,
        commitments: ['C11'],
        reviewRoute: { type: 'support', slaCode: 'SLA-SUPPORT-HUMAN' },
      });
      if (!dr.ok) return dr;
      const textSha = await putText(w, 'decline_text', input.text, r.practitioner_id);
      const updated = await updateRequest(w, r.id, ['with_signer', 'drafting'], {
        status: 'declined',
        declineReasonCode: reasonCode,
        declineTextSha: textSha,
        alternative,
        decidedDrId: toUuid(dr.value.decisionRecordId),
      });
      if (!updated) return fail(RECORD_ERRORS.conflict);
      const emitted = await ctx.emit(RecordLetterDeclined, { request_id: typed.request(r.id), reason_code: reasonCode, alternative }, { aggregateId: r.id, subjectPractitionerId: r.practitioner_id });
      if (!emitted.ok) return emitted;
      return ok({ requestId: r.id });
    });
  },
});
