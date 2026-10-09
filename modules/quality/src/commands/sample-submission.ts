/**
 * quality.SampleSubmission (16 §5.1, §4.1; system): the assessment of one submission revision with a reproducible,
 * unpredictable sampling decision; observations; `quality.submission.sampled` or (not sampled, same transaction)
 * `quality.submission.accepted`. Idempotent on the submission. A missing sampling key or policy fails toward more
 * review (π = 1) and is reported in the output for the ops alert (AP11).
 */
import { defineCommand, isSystem } from '@pantheons/kernel';
import { z } from 'zod';
import { intakeSubmission, submissionFacts } from './sampling-core';

export const SampleSubmission = defineCommand({
  name: 'quality.SampleSubmission',
  input: submissionFacts,
  output: z.object({ assessmentId: z.string(), status: z.string(), sampled: z.boolean(), reason: z.string(), keyMissing: z.boolean(), houseDefault: z.boolean(), existing: z.boolean() }),
  consequential: false,
  errors: ['QUALITY.SUBMISSION_NOT_FOUND'],
  authorize: (actor) => isSystem(actor),
  handler: (ctx, input) => intakeSubmission(ctx, input, 'sample'),
});
