/**
 * iam.RecordAuthEmailSent (10 §4.1 step 5, 22 §4.7, 35 R-165): after the Send Email Hook handed the sign-in email
 * to the provider, emit `iam.auth_email.sent` so 22 records the p0 message and counts it against the send budget.
 * The token is never in the payload (COM-14). System actor `iam.send_auth_email` only.
 * [decided in build: 10 names the event but no command; the manifest generator should list this name.]
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { IamAuthEmailSent } from '@pantheons/contracts/iam';
import { z } from 'zod';

export const RecordAuthEmailSent = defineCommand({
  name: 'iam.RecordAuthEmailSent',
  input: z.object({
    userId: z.uuid().nullable(),
    attemptId: z.uuid(),
    templateVersionId: z.uuid(),
    providerMessageId: z.string().min(1).max(200),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'iam.send_auth_email'),
  handler: async (ctx, input) => {
    const emitted = await ctx.emit(
      IamAuthEmailSent,
      { user_id: input.userId, template_version_id: input.templateVersionId, provider_message_id: input.providerMessageId, attempt_id: input.attemptId },
      { aggregateId: input.attemptId },
    );
    return emitted.ok ? ok({ eventId: emitted.value.id }) : emitted;
  },
});
