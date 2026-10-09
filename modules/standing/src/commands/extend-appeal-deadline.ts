/**
 * `standing.ExtendAppealDeadline` (18 §3.3, §4.6 step 4): the assigned reviewer asks the practitioner for more time
 * (≤ `C4.appeal_extension_max_business_days`, with a reason). Nothing moves until the practitioner agrees
 * (`AgreeAppealExtension`); one pending request at a time.
 */
import { StandingAppealExtensionRequested } from '@pantheons/contracts/standing';
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { appeal, insertMessage, messagesOf, storeText } from '../infra/case-repo';
import { readNumber } from '../infra/parameters';
import { isSignedIn } from './authorize';
import { apl, locale, uuidOf } from './shared';

export const ExtendAppealDeadline = defineCommand({
  name: 'standing.ExtendAppealDeadline',
  consequential: false,
  input: z.object({ appealId: z.string().min(1), businessDays: z.number().int().min(1).max(60), reason: z.string().min(10).max(2000) }),
  output: z.object({ messageId: z.string() }),
  errors: ['STANDING.EXTENSION_TOO_LONG', 'STANDING.EXTENSION_PENDING'],
  authorize: (actor) => isSignedIn(actor) && actor.kind === 'staff',
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    if (!a) return fail(STANDING_ERRORS.notFound);
    if (a.status !== 'assigned' || a.assigned_reviewer_user_id !== ctx.actor.userId) return fail({ code: 'STANDING.NOT_ASSIGNED_REVIEWER', category: 'forbidden' });
    const max = await readNumber(ctx, 'C4.appeal_extension_max_business_days');
    if (!max.ok) return max;
    if (input.businessDays > max.value) return fail({ ...STANDING_ERRORS.extensionTooLong, details: { max: max.value } });
    const thread = await messagesOf(ctx.tx, { reviewId: null, appealIds: [a.id] });
    const pending = thread.some((m) => m.kind === 'extension_request' && !thread.some((r) => r.in_reply_to_id === m.id));
    if (pending) return fail(STANDING_ERRORS.extensionPending);
    return ctx.asWriter('standing', async (w) => {
      const sha = await storeText(w, 'message_body', input.reason, locale(ctx), a.practitioner_id);
      const messageId = await insertMessage(w, { threadType: 'appeal', threadId: a.id, kind: 'extension_request', authorKind: 'reviewer', authorUserId: ctx.actor.userId, visibility: 'practitioner_visible', bodySha256: sha, extensionBusinessDays: input.businessDays });
      const e = await ctx.emit(StandingAppealExtensionRequested, { appeal_id: apl(a.id), message_id: messageId, business_days: input.businessDays }, { aggregateId: a.id, subjectPractitionerId: a.practitioner_id });
      if (!e.ok) return e;
      return ok({ messageId });
    });
  },
});
