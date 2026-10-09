/**
 * record.RevokeVerifyCode (19 §3.6): the owner may revoke a PDF snapshot code (entry and letter codes prove a fact;
 * owners control exposure with visibility and links instead); staff with `record:write` revoke a code issued in
 * error with a second approver and DR `RECORD/revoke_code`. The verify page then shows the honest revoked state.
 */
import { RecordVerifyCodeRevoked } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { staffCan } from '../infra/authz';
import { findCodeById, revokeCode } from '../infra/codes';
import { decide } from './_ops/decisions';
import { fail, isPractitioner, isStaffWith, typed } from './_support';

export const RevokeVerifyCode = defineCommand({
  name: 'record.RevokeVerifyCode',
  input: z.object({ verifyCodeId: z.uuid(), reason: z.enum(['owner_withdrew', 'issued_in_error']), secondApproverUserId: z.uuid().optional(), reasoning: z.string().min(40).max(2000).optional() }),
  output: z.object({ verifyCodeId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.CODE_NOT_REVOCABLE_BY_OWNER', 'RECORD.SECOND_APPROVER_REQUIRED'],
  authorize: (actor, input) => (input.reason === 'owner_withdrew' ? isPractitioner(actor) : isStaffWith(actor, ['qa_lead'])),
  handler: async (ctx, input) => {
    const code = await findCodeById(ctx.tx, input.verifyCodeId);
    if (!code) return fail(RECORD_ERRORS.notFound);
    if (input.reason === 'owner_withdrew') {
      if (code.practitioner_id !== ctx.actor.practitionerId) return fail(RECORD_ERRORS.notFound);
      if (code.target_type !== 'record_snapshot') return fail(RECORD_ERRORS.codeNotRevocableByOwner);
    } else {
      if (!(await staffCan(ctx.tx, 'record:write'))) return fail(RECORD_ERRORS.forbidden);
      if (!input.secondApproverUserId || input.secondApproverUserId === ctx.actor.userId) return fail(RECORD_ERRORS.secondApproverRequired);
    }
    return ctx.asWriter('record', async (w) => {
      if (input.reason === 'issued_in_error') {
        const dr = await decide(ctx, {
          action: 'RECORD/revoke_code',
          reasonCode: 'RECORD/issued_in_error',
          reasoning: input.reasoning ?? 'The verify code was issued in error and is withdrawn; the verify page shows the revoked state.',
          subject: { type: 'verify_code', id: code.id },
          subjectPractitionerId: code.practitioner_id,
          commitments: ['C11'],
          secondApproverUserId: input.secondApproverUserId ?? null,
        });
        if (!dr.ok) return dr;
      }
      if (!(await revokeCode(w, code.id, input.reason))) return fail(RECORD_ERRORS.conflict);
      const emitted = await ctx.emit(RecordVerifyCodeRevoked, { verify_code_id: typed.code(code.id), reason: input.reason }, { aggregateId: code.id, subjectPractitionerId: code.practitioner_id });
      if (!emitted.ok) return emitted;
      return ok({ verifyCodeId: code.id });
    });
  },
});
