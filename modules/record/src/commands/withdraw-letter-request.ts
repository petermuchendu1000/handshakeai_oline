/** record.WithdrawLetterRequest (19 §3.7): the owner withdraws an open request; the unsigned draft is deleted. */
import { RecordLetterWithdrawn } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { deleteDraft, findRequest, updateRequest } from '../infra/letters';
import { fail, isPractitioner, ownPractitionerId, typed } from './_support';

export const WithdrawLetterRequest = defineCommand({
  name: 'record.WithdrawLetterRequest',
  input: z.object({ requestId: z.uuid() }),
  output: z.object({ requestId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.LETTER_ALREADY_DECIDED'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const r = await findRequest(ctx.tx, input.requestId);
    if (!r || r.practitioner_id !== ownPractitionerId(ctx)) return fail(RECORD_ERRORS.notFound);
    return ctx.asWriter('record', async (w) => {
      const updated = await updateRequest(w, r.id, ['unassigned', 'with_signer', 'drafting'], { status: 'withdrawn' });
      if (!updated) return fail(RECORD_ERRORS.letterAlreadyDecided);
      await deleteDraft(w, r.id);
      const emitted = await ctx.emit(RecordLetterWithdrawn, { request_id: typed.request(r.id) }, { aggregateId: r.id, subjectPractitionerId: r.practitioner_id });
      if (!emitted.ok) return emitted;
      return ok({ requestId: r.id });
    });
  },
});
