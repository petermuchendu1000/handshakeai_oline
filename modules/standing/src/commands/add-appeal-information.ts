/**
 * `standing.AddAppealInformation` (18 §4.6 step 3; E-41/E-42 "Add information"): a message, with optional files, on the
 * account review or appeal thread, any time before the decision is published. New information never restarts the
 * clock (A-24). The Practitioner Advocate may add on the practitioner's behalf, labelled (D-49).
 */
import { StandingAppealInformationAdded } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { EVIDENCE_MEDIA_KINDS } from '../domain/attach-evidence';
import { STANDING_ERRORS } from '../domain/errors';
import { accountReview, appeal, citeEvidence, decisionOf, insertMessage, storeText } from '../infra/case-repo';
import { createEvidenceAttacher } from '../infra/evidence-attacher';
import { readNumber } from '../infra/parameters';
import { isPractitioner, isSignedIn } from './authorize';
import { apl, arv, locale, uuidOf } from './shared';

export const AddAppealInformation = defineCommand({
  name: 'standing.AddAppealInformation',
  consequential: false,
  input: z.object({
    thread: z.object({ type: z.enum(['account_review', 'appeal']), id: z.string().min(1) }),
    body: z.string().min(1).max(20_000),
    attachments: z.array(z.object({ fileId: z.string().min(1), mediaKind: z.enum(EVIDENCE_MEDIA_KINDS), description: z.string().max(2000).optional() })).max(10).default([]),
    idempotencyKey: z.uuid(),
  }),
  output: z.object({ messageId: z.string() }),
  errors: ['STANDING.DECISION_ALREADY_PUBLISHED', 'STANDING.RESPONSE_TOO_LONG'],
  authorize: (actor) => isPractitioner(actor) || (isSignedIn(actor) && hasStaffRole(actor, 'practitioner_advocate')),
  handler: async (ctx, input) => {
    const id = uuidOf(input.thread.id);
    if (!id) return fail(STANDING_ERRORS.notFound);
    const max = await readNumber(ctx, 'standing.appeal_statement_max_chars');
    if (!max.ok) return max;
    if (input.body.length > max.value) return fail({ ...STANDING_ERRORS.responseTooLong, details: { max: max.value } });
    let practitionerId: string;
    let reviewId: string | null = null;
    if (input.thread.type === 'appeal') {
      const a = await appeal(ctx.tx, id);
      if (!a) return fail(STANDING_ERRORS.notFound);
      if (a.status === 'decided' || (await decisionOf(ctx.tx, a.id))?.status === 'published') return fail(STANDING_ERRORS.decisionAlreadyPublished);
      if (a.status === 'withdrawn') return fail(STANDING_ERRORS.threadClosed);
      practitionerId = a.practitioner_id;
    } else {
      const r = await accountReview(ctx.tx, id);
      if (!r) return fail(STANDING_ERRORS.notFound);
      if (['decided', 'withdrawn', 'closed'].includes(r.status)) return fail(STANDING_ERRORS.decisionAlreadyPublished);
      practitionerId = r.practitioner_id;
      reviewId = r.id;
    }
    if (ctx.actor.kind === 'practitioner' && practitionerId !== ctx.actor.practitionerId) return fail(STANDING_ERRORS.notFound);
    return ctx.asWriter('standing', async (w) => {
      const loc = locale(ctx);
      const sha = await storeText(w, 'message_body', input.body, loc, practitionerId);
      const messageId = await insertMessage(w, { threadType: input.thread.type, threadId: id, kind: 'add_information', authorKind: ctx.actor.kind === 'staff' ? 'advocate' : 'practitioner', authorUserId: ctx.actor.userId, visibility: 'practitioner_visible', bodySha256: sha });
      const attacher = createEvidenceAttacher({ tx: w, actor: ctx.actor, module: 'standing' });
      let pos = 0;
      for (const a of input.attachments) {
        const ev = await attacher.attachEvidence({ fileId: a.fileId, source: 'practitioner_upload', mediaKind: a.mediaKind, ...(a.description ? { description: a.description } : {}), subjectPractitionerId: practitionerId });
        if (!ev.ok) return ev;
        pos += 1;
        await citeEvidence(w, { citedByType: 'appeal_message', citedById: messageId, evidenceItemId: toUuid(ev.value.evidenceItemId), position: pos, visible: true, locale: loc });
      }
      const emitted = await ctx.emit(StandingAppealInformationAdded, { ...(input.thread.type === 'appeal' ? { appeal_id: apl(id) } : { account_review_id: arv(reviewId as string) }), message_id: messageId }, { aggregateId: id, subjectPractitionerId: practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ messageId });
    });
  },
});
