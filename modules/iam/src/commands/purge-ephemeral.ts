/**
 * iam.PurgeEphemeral (job `iam.purge_ephemeral`, 10 §7). Hard-deletes what must not be kept: expired auth
 * throttles and sign-in attempts, consumed or expired phone-code challenges, superseded recovery codes, and
 * session contexts past their retention window (10 §2.2 retention rows, `34` §4.2 `ephemeral`).
 *
 * This is a C15 control as much as a housekeeping job: a 6-digit code's hash, a browser nonce and a device
 * hash have no reason to exist an hour after they stop working.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { purgeEphemeral } from '../infra/purge-repo';
import { readNumber } from '../infra/parameters';

export const PurgeEphemeral = defineCommand({
  name: 'iam.PurgeEphemeral',
  input: z.object({ batchSize: z.number().int().min(1).max(10000).default(1000) }),
  output: z.object({
    throttles: z.number().int().nonnegative(),
    signInAttempts: z.number().int().nonnegative(),
    challenges: z.number().int().nonnegative(),
    recoveryCodes: z.number().int().nonnegative(),
    sessionContexts: z.number().int().nonnegative(),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const retentionDays = await readNumber(ctx, 'iam.session_context_retention_days');
    if (!retentionDays.ok) return retentionDays;
    return ctx.asWriter('iam', async (w) => ok(await purgeEphemeral(w, input.batchSize, retentionDays.value)));
  },
});
