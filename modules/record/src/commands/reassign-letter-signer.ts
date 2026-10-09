/**
 * record.ReassignLetterSigner (19 §3.7): at sign_by_on + `record.letter_reassign_grace_business_days`, on a signer
 * restriction or access end, or by a qa_lead. Another eligible signer (never the current one); the draft resets to
 * the generated draft; the practitioner is told who (E-37 "Signer unavailable").
 */
import { RecordLetterSignerAssigned } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { addBusinessDays, dayOf } from '../domain/calendar';
import { RECORD_ERRORS } from '../domain/errors';
import { staffCan } from '../infra/authz';
import { findSettings } from '../infra/entries';
import { holderName } from '../infra/issue-code';
import { findRequest, updateRequest, upsertDraft } from '../infra/letters';
import { draftFor, eligibleSigners } from './_ops/letters';
import { fail, isAnySystem, isStaffWith, params, typed } from './_support';

export const ReassignLetterSigner = defineCommand({
  name: 'record.ReassignLetterSigner',
  input: z.object({ requestId: z.uuid(), signerUserId: z.uuid().optional() }),
  output: z.object({ requestId: z.uuid(), signerUserId: z.uuid(), signByOn: z.string(), reassignmentCount: z.number().int() }),
  consequential: false,
  errors: ['RECORD.SIGNER_NOT_ELIGIBLE', 'RECORD.NO_ELIGIBLE_SIGNER'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['qa_lead']),
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'letters:write'))) return fail(RECORD_ERRORS.forbidden);
    const r = await findRequest(ctx.tx, input.requestId);
    if (!r) return fail(RECORD_ERRORS.notFound);
    if (r.status !== 'with_signer' && r.status !== 'drafting') return fail(RECORD_ERRORS.letterAlreadyDecided);
    const p = await params(ctx, ['record.letter_signer_max_open', 'C11.letter_sign_business_days']);
    if (!p.ok) return p;
    const eligible = await eligibleSigners(ctx, r.practitioner_id, r.field_id, p.value['record.letter_signer_max_open'], r.signer_user_id ? [r.signer_user_id] : []);
    if (!eligible.ok) return eligible;
    const chosen = input.signerUserId ? eligible.value.find((s) => s.userId === input.signerUserId) : eligible.value[0];
    if (!chosen) return fail(input.signerUserId ? RECORD_ERRORS.signerNotEligible : RECORD_ERRORS.noEligibleSigner);
    const settings = await findSettings(ctx.tx, r.practitioner_id);
    const draft = await draftFor(ctx, { purpose: r.purpose, holder: await holderName(ctx, r.practitioner_id), recordRef: settings?.record_ref ?? 'RC-', lineageIds: r.covered_lineage_ids });
    const signByOn = addBusinessDays(dayOf(ctx.now), p.value['C11.letter_sign_business_days']);
    return ctx.asWriter('record', async (w) => {
      const updated = await updateRequest(w, r.id, ['with_signer', 'drafting'], { status: 'with_signer', signerUserId: chosen.userId, signByOn, reassign: true });
      if (!updated) return fail(RECORD_ERRORS.conflict);
      await upsertDraft(w, r.id, draft.templateVersion, draft.body, draft.claims);
      const emitted = await ctx.emit(
        RecordLetterSignerAssigned,
        { request_id: typed.request(r.id), signer_user_id: typed.user(chosen.userId), sign_by_on: signByOn, reassignment_count: updated.reassignment_count },
        { aggregateId: r.id, subjectPractitionerId: r.practitioner_id },
      );
      if (!emitted.ok) return emitted;
      return ok({ requestId: r.id, signerUserId: chosen.userId, signByOn, reassignmentCount: updated.reassignment_count });
    });
  },
});
