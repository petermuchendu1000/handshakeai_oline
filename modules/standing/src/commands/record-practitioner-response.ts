/**
 * `standing.RecordPractitionerResponse` (18 §3.1 information-request rows, §4.6 step 1): the practitioner answers an
 * information request (in-app only, never by email reply, S-28.2); an information-request review moves to `responded`
 * and `standing.account_review.responded` tells the origin module (11, 25) to re-check.
 */
import { StandingAccountReviewResponded } from '@pantheons/contracts/standing';
import { defineCommand, fail, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { EVIDENCE_MEDIA_KINDS } from '../domain/attach-evidence';
import { STANDING_ERRORS } from '../domain/errors';
import { accountReview, citeEvidence, insertMessage, message, setReviewStatus, storeText } from '../infra/case-repo';
import { createEvidenceAttacher } from '../infra/evidence-attacher';
import { isPractitioner } from './authorize';
import { arv, locale, uuidOf } from './shared';

export const RecordPractitionerResponse = defineCommand({
  name: 'standing.RecordPractitionerResponse',
  consequential: false,
  input: z.object({
    accountReviewId: z.string().min(1),
    inReplyToId: z.uuid(),
    body: z.string().min(1).max(5000),
    attachments: z.array(z.object({ fileId: z.string().min(1), mediaKind: z.enum(EVIDENCE_MEDIA_KINDS), description: z.string().max(2000).optional() })).max(10).default([]),
    idempotencyKey: z.uuid(),
  }),
  output: z.object({ messageId: z.string() }),
  errors: ['STANDING.THREAD_CLOSED'],
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const id = uuidOf(input.accountReviewId);
    const review = id ? await accountReview(ctx.tx, id) : null;
    if (!review || review.practitioner_id !== ctx.actor.practitionerId) return fail(STANDING_ERRORS.notFound);
    const request = await message(ctx.tx, input.inReplyToId);
    if (!request || request.kind !== 'information_request' || request.addressed_to !== 'practitioner') return fail(STANDING_ERRORS.threadClosed);
    if (!['open', 'responded', 'in_review'].includes(review.status)) return fail(STANDING_ERRORS.threadClosed);
    return ctx.asWriter('standing', async (w) => {
      const loc = locale(ctx);
      const sha = await storeText(w, 'message_body', input.body, loc, review.practitioner_id);
      const threadType = request.appeal_id ? 'appeal' : 'account_review';
      const messageId = await insertMessage(w, { threadType, threadId: request.appeal_id ?? review.id, kind: 'information_response', authorKind: 'practitioner', authorUserId: ctx.actor.userId, visibility: 'practitioner_visible', inReplyToId: request.id, bodySha256: sha });
      const attacher = createEvidenceAttacher({ tx: w, actor: ctx.actor, module: 'standing' });
      let pos = 0;
      for (const a of input.attachments) {
        const ev = await attacher.attachEvidence({ fileId: a.fileId, source: 'practitioner_upload', mediaKind: a.mediaKind, ...(a.description ? { description: a.description } : {}), subjectPractitionerId: review.practitioner_id });
        if (!ev.ok) return ev;
        pos += 1;
        await citeEvidence(w, { citedByType: 'appeal_message', citedById: messageId, evidenceItemId: toUuid(ev.value.evidenceItemId), position: pos, visible: true, locale: loc });
      }
      if (review.kind === 'information_request' && review.status === 'open') await setReviewStatus(w, review.id, ['open'], 'responded');
      const emitted = await ctx.emit(StandingAccountReviewResponded, { account_review_id: arv(review.id), message_id: messageId }, { aggregateId: review.id, subjectPractitionerId: review.practitioner_id });
      if (!emitted.ok) return emitted;
      return ok({ messageId });
    });
  },
});
