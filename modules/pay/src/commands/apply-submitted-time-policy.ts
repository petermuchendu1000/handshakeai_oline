/**
 * pay.ApplySubmittedTimePolicy (17 §5.4 `quality.submission.not_accepted`, 35 R-039, R-101): under the build default
 * `on_submission` a not-accepted submission changes no money; under `on_acceptance` its submitted lines stay pending
 * until the appeal path ends or `pay.submitted_time_max_pending_days` passes (`pay.accept_long_pending`).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { linesByBrief } from '../infra/lines';
import { guarded, textParam } from './_shared';

export const ApplySubmittedTimePolicy = defineCommand({
  name: 'pay.ApplySubmittedTimePolicy',
  input: z.object({ briefId: z.uuid(), submissionId: z.uuid().nullable().default(null) }),
  output: z.object({ policy: z.string(), pendingLines: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const policy = await textParam(ctx, 'pay.submitted_time_payable_policy');
      if (!policy.ok) return policy;
      const pending = (await linesByBrief(ctx.tx, input.briefId)).filter((l) => l.status === 'submitted').length;
      return ok({ policy: policy.value, pendingLines: pending });
    }),
});
