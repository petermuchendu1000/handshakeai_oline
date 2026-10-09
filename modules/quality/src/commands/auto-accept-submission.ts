/**
 * quality.AutoAcceptSubmission (16 §5.1; system): accepts an unsampled revision (never a qualification attempt,
 * which is always reviewed). Refuses when the recorded decision would sample it.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { qfail } from './common';
import { intakeSubmission, submissionFacts } from './sampling-core';

export const AutoAcceptSubmission = defineCommand({
  name: 'quality.AutoAcceptSubmission',
  input: submissionFacts,
  output: z.object({ assessmentId: z.string(), status: z.string() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    if (input.purpose === 'qualification') return qfail('invalidTransition', { reason: 'qualification_always_reviewed' });
    const r = await intakeSubmission(ctx, input, 'auto_accept_only');
    if (!r.ok) return r;
    if (r.value.status === 'not_auto_acceptable') return qfail('invalidTransition', { reason: 'sampled' });
    return ok({ assessmentId: r.value.assessmentId, status: r.value.status });
  },
});
