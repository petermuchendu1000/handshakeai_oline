/** iam.GetSignInStatus (10 §5.2; S-02, S-03): through the nonce-bound read helper, any actor. */
import { defineQuery, ok } from '@pantheons/kernel';
import { readSignInAttempt } from '../infra/sign-in-repo';
import { GetSignInStatus } from '@pantheons/contracts/iam';

export const getSignInStatus = defineQuery(GetSignInStatus, {
  handler: async (ctx, input) => ok(await readSignInAttempt(ctx.tx, input.attemptId, input.browserNonceSha256)),
});
