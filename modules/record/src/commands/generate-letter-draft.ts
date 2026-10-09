/**
 * record.GenerateLetterDraft (19 §3.8, §4.6 item 1): regenerates the deterministic draft for a request (on
 * reassignment, or a `sector_only_letter` alternative limited to sector facts). No previous signer text carries over.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { findSettings } from '../infra/entries';
import { holderName } from '../infra/issue-code';
import { findRequest, upsertDraft } from '../infra/letters';
import { draftFor } from './_ops/letters';
import { fail, isAnySystem, isStaffWith } from './_support';

export const GenerateLetterDraft = defineCommand({
  name: 'record.GenerateLetterDraft',
  input: z.object({ requestId: z.uuid(), sectorOnly: z.boolean().default(false) }),
  output: z.object({ letterId: z.uuid(), claimCount: z.number().int() }),
  consequential: false,
  errors: ['RECORD.LETTER_COVERAGE_INVALID'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['qa_lead']),
  handler: async (ctx, input) => {
    const r = await findRequest(ctx.tx, input.requestId);
    if (!r) return fail(RECORD_ERRORS.notFound);
    if (!['unassigned', 'with_signer', 'drafting'].includes(r.status)) return fail(RECORD_ERRORS.letterAlreadyDecided);
    const settings = await findSettings(ctx.tx, r.practitioner_id);
    const draft = await draftFor(ctx, { purpose: r.purpose, holder: await holderName(ctx, r.practitioner_id), recordRef: settings?.record_ref ?? 'RC-', lineageIds: r.covered_lineage_ids, sectorOnly: input.sectorOnly });
    if (draft.claims.length === 0) return fail(RECORD_ERRORS.letterCoverageInvalid);
    const letter = await ctx.asWriter('record', (w) => upsertDraft(w, r.id, draft.templateVersion, draft.body, draft.claims));
    return ok({ letterId: letter.id, claimCount: draft.claims.length });
  },
});
