/** record.OpenLetterDraft (19 §3.7): the assigned signer opens the draft; the practitioner sees "Drafting". */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { findRequest, updateRequest } from '../infra/letters';
import { fail, isPractitioner } from './_support';

export const OpenLetterDraft = defineCommand({
  name: 'record.OpenLetterDraft',
  input: z.object({ requestId: z.uuid() }),
  output: z.object({ requestId: z.uuid(), status: z.literal('drafting') }),
  consequential: false,
  errors: ['RECORD.NOT_ASSIGNED_SIGNER'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const r = await findRequest(ctx.tx, input.requestId);
    if (!r || r.signer_user_id !== ctx.actor.userId) return fail(RECORD_ERRORS.notAssignedSigner);
    if (r.status === 'drafting') return ok({ requestId: r.id, status: 'drafting' as const });
    if (r.status !== 'with_signer') return fail(RECORD_ERRORS.letterAlreadyDecided);
    const updated = await ctx.asWriter('record', (w) => updateRequest(w, r.id, ['with_signer'], { status: 'drafting' }));
    if (!updated) return fail(RECORD_ERRORS.conflict);
    return ok({ requestId: r.id, status: 'drafting' as const });
  },
});
