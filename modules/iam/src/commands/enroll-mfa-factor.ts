/**
 * iam.EnrollMfaFactor (10 §5.1, §4.2; S-04, E-50). Called by the flow after Supabase verified the first TOTP code,
 * which turned the session into `aal2`. One transaction: the session context records `aal2`, a new batch of ten
 * recovery codes replaces the live one (keyed hashes only; the codes are shown once by the page,
 * I-10-13 `iam.secrets_never_persisted_in_clear`), `users.mfa_enrolled_at` is set on the first factor, and
 * `iam.mfa_factor.enrolled` is emitted.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { IamMfaFactorEnrolled } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { RECOVERY_CODES_PER_BATCH } from '../domain/recovery-codes';
import { recordAudit } from '../infra/audit';
import { raiseSessionAal, replaceRecoveryCodes } from '../infra/sign-in-repo';
import { isSignedIn } from './authorize';

export const EnrollMfaFactor = defineCommand({
  name: 'iam.EnrollMfaFactor',
  input: z.object({
    factorId: z.uuid(),
    /** The assurance level of the session Supabase returned after verifying the code. */
    sessionAal: z.enum(['aal1', 'aal2']),
    recoveryCodeSha256s: z.array(z.string().regex(/^[0-9a-f]{64}$/)).length(RECOVERY_CODES_PER_BATCH),
  }),
  output: z.object({ recoveryCodesStored: z.number().int() }),
  consequential: false,
  errors: [IAM_ERRORS.mfaNotVerified.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    if (input.sessionAal !== 'aal2') return fail(IAM_ERRORS.mfaNotVerified);
    const userId = ctx.actor.userId as string;
    const sessionId = ctx.actor.sessionId as string;
    return ctx.asWriter('iam', async (w) => {
      await raiseSessionAal(w, sessionId, userId, 'aal2');
      await replaceRecoveryCodes(w, userId, input.recoveryCodeSha256s);
      const emitted = await ctx.emit(IamMfaFactorEnrolled, { user_id: formatTypedId('usr', userId), factor_type: 'totp' }, { aggregateId: userId });
      if (!emitted.ok) return emitted;
      await recordAudit(w, {
        action: 'create',
        objectType: 'mfa_factor',
        objectId: input.factorId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
      });
      return ok({ recoveryCodesStored: input.recoveryCodeSha256s.length });
    });
  },
});
