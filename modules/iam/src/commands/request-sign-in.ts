/**
 * iam.RequestSignIn (10 §5.1, §4.1 steps 1–3; S-01, S-02, S-03, S-05, S-10).
 *
 * Runs as the anonymous actor. The flow (flows/sign-in.ts) has already validated the email, computed its keyed
 * hash and mask and verified the bot check; the raw address never reaches this command or the database
 * (C15). Effects: the exact auth throttles per email and per network address, then one `sign_in_attempts` row.
 * The provider call (`signInWithOtp`) happens AFTER this transaction commits (00 §10: no external call inside a
 * transaction).
 *
 * Enumeration safety (I-10-09, `iam.sign_in_enumeration_safe`): nothing here reads whether the address has an
 * account, so the result is the same for new and known addresses.
 */
import { addSeconds, compareInstants, defineCommand, fail, ok, type Instant } from '@pantheons/kernel';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { SIGN_IN_HOSTS } from '../domain/hosts';
import { registerAttempt, throttleKey } from '../domain/throttle';
import { readNumbers } from '../infra/parameters';
import { insertSignInAttempt, lockThrottle, saveThrottle } from '../infra/sign-in-repo';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const requestSignInInput = z.object({
  host: z.enum(SIGN_IN_HOSTS),
  emailSha256: sha256,
  emailMasked: z.string().min(3).max(320),
  ipSha256: sha256,
  browserNonceSha256: sha256,
  nextPath: z.string().regex(/^\/(?!\/)/).max(512).nullable(),
  botCheck: z.enum(['passed', 'failed', 'unavailable']),
});

export const RequestSignIn = defineCommand({
  name: 'iam.RequestSignIn',
  input: requestSignInInput,
  output: z.object({ attemptId: z.uuid(), emailMasked: z.string(), expiresAt: z.string() }),
  consequential: false,
  errors: [IAM_ERRORS.rateLimited.code, 'IAM.BOT_CHECK_FAILED'],
  authorize: (actor) => actor.kind === 'anonymous',
  handler: async (ctx, input) => {
    if (input.botCheck === 'failed') return fail({ code: 'IAM.BOT_CHECK_FAILED', category: 'validation' });

    // Every N value is a parameter read at the command's instant (00 §12.3).
    const params = await readNumbers(ctx, ['iam.otp_requests_per_email_per_10min', 'iam.otp_requests_per_ip_per_hour', 'iam.otp_ttl_seconds']);
    if (!params.ok) return params;
    const p = params.value;

    return ctx.asWriter('iam', async (w) => {
      const checks = [
        { key: throttleKey('otp_request', 'email', input.emailSha256), policy: { limit: p['iam.otp_requests_per_email_per_10min'], windowSeconds: 600 } },
        { key: throttleKey('otp_request', 'ip', input.ipSha256), policy: { limit: p['iam.otp_requests_per_ip_per_hour'], windowSeconds: 3600 } },
      ];
      // The windows are part of the parameters' definitions (`…_per_10min`, `…_per_hour`, 10 §4.1 step 1).
      let retryAt: Instant | null = null;
      for (const check of checks) {
        const decision = registerAttempt(await lockThrottle(w, check.key), check.policy, ctx.now);
        await saveThrottle(w, check.key, decision.next);
        if (!decision.allowed && decision.retryAt) retryAt = retryAt === null || compareInstants(decision.retryAt, retryAt) > 0 ? decision.retryAt : retryAt;
      }
      // A refused request rolls back, so a lock costs no counter; the next request recomputes the same lock.
      if (retryAt !== null) return fail({ ...IAM_ERRORS.rateLimited, details: { retryAt } });

      const expiresAt = addSeconds(ctx.now, p['iam.otp_ttl_seconds']);
      const attemptId = await insertSignInAttempt(w, {
        emailSha256: input.emailSha256,
        emailMasked: input.emailMasked,
        browserNonceSha256: input.browserNonceSha256,
        nextPath: input.nextPath,
        expiresAt,
      });
      return ok({ attemptId, emailMasked: input.emailMasked, expiresAt });
    });
  },
});
