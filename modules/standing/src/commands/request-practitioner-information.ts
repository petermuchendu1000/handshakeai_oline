/**
 * `standing.RequestPractitionerInformation` (18 §4.6 steps 1–2): the assigned reviewer, or the origin team on an
 * information-request review, asks the practitioner (practitioner-visible, S-28.2: answered in-app only) or the
 * original team (internal; the original team never sees the reviewer's notes). The clock is not paused.
 */
import { StandingAccountReviewInformationRequested } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { accountReview, appeal, insertMessage, setReviewStatus, storeText } from '../infra/case-repo';
import { staffCan } from '../infra/staff-repo';
import { isSignedIn } from './authorize';
import { apl, arv, locale, uuidOf } from './shared';

export const RequestPractitionerInformation = defineCommand({
  name: 'standing.RequestPractitionerInformation',
  consequential: false,
  input: z.object({
    thread: z.object({ type: z.enum(['account_review', 'appeal']), id: z.string().min(1) }),
    addressedTo: z.enum(['practitioner', 'original_team']),
    body: z.string().min(10).max(5000),
    dueAt: z.string().datetime({ offset: true }),
  }),
  output: z.object({ messageId: z.string() }),
  errors: ['STANDING.THREAD_CLOSED', 'STANDING.REVIEWER_EXCLUDED'],
  authorize: (actor) => isSignedIn(actor) && actor.kind === 'staff',
  handler: async (ctx, input) => {
    const id = uuidOf(input.thread.id);
    if (!id) return fail(STANDING_ERRORS.notFound);
    let practitionerId: string;
    let reviewId: string | null = null;
    if (input.thread.type === 'appeal') {
      const a = await appeal(ctx.tx, id);
      if (!a) return fail(STANDING_ERRORS.notFound);
      if (a.status !== 'assigned' || a.assigned_reviewer_user_id !== ctx.actor.userId) return fail(STANDING_ERRORS.reviewerExcluded);
      practitionerId = a.practitioner_id;
    } else {
      const r = await accountReview(ctx.tx, id);
      if (!r) return fail(STANDING_ERRORS.notFound);
      if (r.kind !== 'information_request' || !['open', 'responded'].includes(r.status)) return fail(STANDING_ERRORS.threadClosed);
      const originTeam = hasStaffRole(ctx.actor, 'verification_officer') || hasStaffRole(ctx.actor, 'ts_investigator') || hasStaffRole(ctx.actor, 'ts_lead');
      if (!originTeam || !(await staffCan(ctx.tx, 'account_reviews:read'))) return fail({ code: 'STANDING.NOT_ORIGIN_TEAM', category: 'forbidden' });
      practitionerId = r.practitioner_id;
      reviewId = r.id;
    }
    return ctx.asWriter('standing', async (w) => {
      const sha = await storeText(w, 'message_body', input.body, locale(ctx), practitionerId);
      const messageId = await insertMessage(w, {
        threadType: input.thread.type, threadId: id, kind: 'information_request', authorKind: input.thread.type === 'appeal' ? 'reviewer' : 'original_team', authorUserId: ctx.actor.userId,
        visibility: input.addressedTo === 'practitioner' ? 'practitioner_visible' : 'internal', addressedTo: input.addressedTo, dueAt: input.dueAt, bodySha256: sha,
      });
      if (reviewId) await setReviewStatus(w, reviewId, ['responded'], 'open');
      if (input.addressedTo === 'practitioner') {
        const e = await ctx.emit(StandingAccountReviewInformationRequested, { ...(input.thread.type === 'appeal' ? { appeal_id: apl(id) } : { account_review_id: arv(id) }), message_id: messageId, due_at: input.dueAt }, { aggregateId: id, subjectPractitionerId: practitionerId });
        if (!e.ok) return e;
      }
      return ok({ messageId });
    });
  },
});
