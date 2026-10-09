/**
 * `standing.AgreeAppealExtension` (18 §3.3, §4.6 step 4; 35 R-113): the practitioner answers a reviewer's extension
 * request. Only an agreement moves the due date, through `platform.ExtendClock(clock, new_due_at,
 * practitioner_agreed_extension, dr)` with the practitioner's own DR `CLOCK/extend`; the new date is shown wherever
 * the old one was. A refusal is recorded and the original date stands.
 */
import { StandingAppealDeadlineExtended } from '@pantheons/contracts/standing';
import { defineCommand, fail, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { CONTRACTING_ENTITY_CALENDAR } from '../infra/case-kernel';
import { addBusinessDays, appeal, calendarId, extendAppeal, extendClock, insertMessage, message, messagesOf, storeText } from '../infra/case-repo';
import { isPractitioner } from './authorize';
import { apl, locale, uuidOf } from './shared';

export const AgreeAppealExtension = defineCommand({
  name: 'standing.AgreeAppealExtension',
  // Consequential only on agreement (the DR CLOCK/extend authorises ExtendClock); a refusal changes nothing and
  // records no DR, so the kernel's "consequential ⇒ DR" rule cannot be declared statically here.
  consequential: false,
  input: z.object({ appealId: z.string().min(1), requestMessageId: z.uuid(), agree: z.boolean() }),
  output: z.object({ agreed: z.boolean(), decisionDueAt: z.string() }),
  errors: ['STANDING.NO_PENDING_EXTENSION'],
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const id = uuidOf(input.appealId);
    const a = id ? await appeal(ctx.tx, id) : null;
    if (!a || a.practitioner_id !== ctx.actor.practitionerId) return fail(STANDING_ERRORS.notFound);
    const request = await message(ctx.tx, input.requestMessageId);
    const thread = await messagesOf(ctx.tx, { reviewId: null, appealIds: [a.id] });
    const answered = thread.some((m) => m.in_reply_to_id === input.requestMessageId && (m.kind === 'extension_agreement' || m.kind === 'extension_refusal'));
    if (!request || request.kind !== 'extension_request' || request.appeal_id !== a.id || answered || !['submitted', 'assigned', 'escalated'].includes(a.status)) return fail(STANDING_ERRORS.noPendingExtension);
    const cal = await calendarId(ctx.tx, CONTRACTING_ENTITY_CALENDAR);
    if (!cal) return fail({ code: 'PLATFORM.CALENDAR_INCOMPLETE', category: 'precondition' });
    const days = request.extension_business_days ?? 0;
    // The extended due instant: the same business-day arithmetic as the clock (start of the day after the N-th day).
    const newDueAt = input.agree ? await addBusinessDays(ctx.tx, cal, a.decision_due_at, days) : a.decision_due_at;
    // A decision is consequential only when it changes the clock; a refusal records the answer and nothing else.
    const dr = input.agree
      ? await ctx.recordDecision({
          action: 'CLOCK/extend', reasonCode: 'CLOCK/practitioner_agreed_extension',
          reasoning: `The practitioner agreed to extend the review deadline by ${days} business days at the reviewer's request.`,
          subject: { type: 'sla_clock', id: a.sla_clock_id }, subjectPractitionerId: a.practitioner_id, case: { type: 'appeal', id: a.id },
          commitments: ['C4'], facts: { business_days: days, previous_due_at: a.decision_due_at, new_due_at: newDueAt },
        })
      : null;
    if (dr && !dr.ok) return dr;
    return ctx.asWriter('standing', async (w) => {
      const body = input.agree ? `I agree to the extension of ${days} business days.` : 'I do not agree to the extension.';
      const sha = await storeText(w, 'message_body', body, locale(ctx), a.practitioner_id);
      await insertMessage(w, { threadType: 'appeal', threadId: a.id, kind: input.agree ? 'extension_agreement' : 'extension_refusal', authorKind: 'practitioner', authorUserId: ctx.actor.userId, visibility: 'practitioner_visible', inReplyToId: request.id, bodySha256: sha });
      if (!input.agree || !dr?.ok) {
        return ok({ agreed: false, decisionDueAt: a.decision_due_at });
      }
      await extendClock(w, a.sla_clock_id, newDueAt, toUuid(dr.value.decisionRecordId), 'practitioner', ctx.actor.userId, ctx.actor.correlationId);
      await extendAppeal(w, a.id, newDueAt);
      const emitted = await ctx.emit(StandingAppealDeadlineExtended, { appeal_id: apl(a.id), new_due_at: newDueAt }, { aggregateId: a.id, subjectPractitionerId: a.practitioner_id });
      if (!emitted.ok) return emitted;
      return ok({ agreed: true, decisionDueAt: newDueAt });
    });
  },
});
