/**
 * record.IssueVerifyCode (19 §3.6, §5.1): normally internal to the commands that finalise a target; as a system
 * command it is the backfill that issues codes for final, resolved entries and signed letters that finalised while no
 * `record` signing key was active (19 §8 "a backfill job issues codes when fixed"). Idempotent per target.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { findEntry } from '../infra/entries';
import { holderName, issueVerifyCode } from '../infra/issue-code';
import { findLetter, findRequest } from '../infra/letters';
import { findSnapshot } from '../infra/sharing';
import { isAnySystem } from './_support';

export const IssueVerifyCode = defineCommand({
  name: 'record.IssueVerifyCode',
  input: z.object({ targetType: z.enum(['record_entry', 'reference_letter', 'record_snapshot']), targetId: z.uuid() }),
  output: z.object({ verifyCodeId: z.uuid(), code: z.string() }),
  consequential: false,
  errors: ['RECORD.NO_ACTIVE_SIGNING_KEY', 'RECORD.ENTRY_NOT_SHAREABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    let practitionerId: string | null = null;
    if (input.targetType === 'record_entry') practitionerId = (await findEntry(ctx.tx, input.targetId))?.practitioner_id ?? null;
    else if (input.targetType === 'record_snapshot') practitionerId = (await findSnapshot(ctx.tx, input.targetId))?.practitioner_id ?? null;
    else {
      const l = await findLetter(ctx.tx, input.targetId);
      practitionerId = l ? ((await findRequest(ctx.tx, l.request_id))?.practitioner_id ?? null) : null;
    }
    const name = practitionerId ? await holderName(ctx, practitionerId) : null;
    const code = await ctx.asWriter('record', (w) => issueVerifyCode(w, { type: input.targetType, id: input.targetId }, { now: ctx.now, holderName: name }));
    if (!code.ok) return code;
    return ok({ verifyCodeId: code.value.id, code: code.value.code });
  },
});
