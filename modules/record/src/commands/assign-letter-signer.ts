/**
 * record.AssignLetterSigner (19 §3.7; D-57, REC-12 `record.letter_signer_same_field`): the least-loaded eligible signer
 * (Panel Lead preferred) in the field or its taxonomy parent, or the one a qa_lead names (`letters:write`, checked
 * against the same rule). `sign_by_on` = assignment + `C11.letter_sign_business_days`. Nobody eligible: the request
 * stays unassigned (RECORD.NO_ELIGIBLE_SIGNER; the sweep alerts qa_lead after `record.letter_unassigned_alert_hours`).
 */
import { RecordLetterSignerAssigned } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { addBusinessDays, dayOf } from '../domain/calendar';
import { RECORD_ERRORS } from '../domain/errors';
import { staffCan } from '../infra/authz';
import { findRequest, updateRequest } from '../infra/letters';
import { eligibleSigners } from './_ops/letters';
import { fail, isAnySystem, isStaffWith, params, typed } from './_support';

export const AssignLetterSigner = defineCommand({
  name: 'record.AssignLetterSigner',
  input: z.object({ requestId: z.uuid(), signerUserId: z.uuid().optional() }),
  output: z.object({ requestId: z.uuid(), signerUserId: z.uuid(), signByOn: z.string() }),
  consequential: false,
  errors: ['RECORD.SIGNER_NOT_ELIGIBLE', 'RECORD.NO_ELIGIBLE_SIGNER'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['qa_lead']),
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'letters:write'))) return fail(RECORD_ERRORS.forbidden);
    const r = await findRequest(ctx.tx, input.requestId);
    if (!r) return fail(RECORD_ERRORS.notFound);
    if (r.status !== 'unassigned') return ok({ requestId: r.id, signerUserId: r.signer_user_id as string, signByOn: r.sign_by_on as string });
    const p = await params(ctx, ['record.letter_signer_max_open', 'C11.letter_sign_business_days']);
    if (!p.ok) return p;
    const eligible = await eligibleSigners(ctx, r.practitioner_id, r.field_id, p.value['record.letter_signer_max_open']);
    if (!eligible.ok) return eligible;
    const chosen = input.signerUserId ? eligible.value.find((s) => s.userId === input.signerUserId) : eligible.value[0];
    if (!chosen) return fail(input.signerUserId ? RECORD_ERRORS.signerNotEligible : RECORD_ERRORS.noEligibleSigner);
    const signByOn = addBusinessDays(dayOf(ctx.now), p.value['C11.letter_sign_business_days']);
    return ctx.asWriter('record', async (w) => {
      const updated = await updateRequest(w, r.id, ['unassigned'], { status: 'with_signer', signerUserId: chosen.userId, signByOn });
      if (!updated) return fail(RECORD_ERRORS.conflict);
      const emitted = await ctx.emit(
        RecordLetterSignerAssigned,
        { request_id: typed.request(r.id), signer_user_id: typed.user(chosen.userId), sign_by_on: signByOn, reassignment_count: updated.reassignment_count },
        { aggregateId: r.id, subjectPractitionerId: r.practitioner_id },
      );
      if (!emitted.ok) return emitted;
      return ok({ requestId: r.id, signerUserId: chosen.userId, signByOn });
    });
  },
});
