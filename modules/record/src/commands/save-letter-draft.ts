/**
 * record.SaveLetterDraft (19 §3.8): the assigned signer's working copy (≤ 20,000 characters). Claims follow the body:
 * template claims still present stay linked to their entries; added sentences without facts are the signer's opinion.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { claimsForBody } from '../domain/letters';
import { findLetter, findRequest, saveDraft } from '../infra/letters';
import { fail, isPractitioner } from './_support';

export const SaveLetterDraft = defineCommand({
  name: 'record.SaveLetterDraft',
  input: z.object({ letterId: z.uuid(), draftBody: z.string().min(1).max(20000), lockVersion: z.number().int().nonnegative() }),
  output: z.object({ letterId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.NOT_ASSIGNED_SIGNER', 'RECORD.CONFLICT'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const l = await findLetter(ctx.tx, input.letterId);
    const r = l ? await findRequest(ctx.tx, l.request_id) : null;
    if (!l || !r || r.signer_user_id !== ctx.actor.userId) return fail(RECORD_ERRORS.notAssignedSigner);
    if (r.status !== 'drafting' || l.status !== 'draft') return fail(RECORD_ERRORS.letterAlreadyDecided);
    const saved = await ctx.asWriter('record', (w) => saveDraft(w, l.id, input.lockVersion, input.draftBody, claimsForBody(input.draftBody, l.claims)));
    if (!saved) return fail(RECORD_ERRORS.conflict);
    return ok({ letterId: l.id });
  },
});
