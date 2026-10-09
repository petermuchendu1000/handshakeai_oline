/**
 * comms.RecordSendResults (22 §3.2 sending → sent / queued / failed): the transaction after the provider call of
 * DeliverMessage. Accepted → `sent` with the provider ID, a `queued` delivery row and comms.message.sent; retryable →
 * back to `queued` with backoff and the budget slot released; permanent or exhausted → `failed` and
 * comms.message.failed (24 opens a system ticket for p1_rights, 35 R-048). System only.
 */
import { CommsMessageFailed, CommsMessageSent } from '@pantheons/contracts/comms';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { sendRetryAt } from '../domain/channels';
import { releaseBudget } from '../infra/budget-repo';
import { insertDelivery, messageById, setStatus } from '../infra/messages-repo';
import { readNumber } from '../infra/parameters';
import { isCommsSystem } from './authorize';

export const RecordSendResults = defineCommand({
  name: 'comms.RecordSendResults',
  input: z.object({
    results: z.array(
      z.object({
        messageId: z.uuid(),
        outcome: z.enum(['accepted', 'retryable', 'permanent']),
        providerMessageId: z.string().nullable(),
        httpStatus: z.number().int().nullable(),
        reservedAt: z.string(),
      }),
    ),
  }),
  output: z.object({ sent: z.number().int(), retried: z.number().int(), failed: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    const maxAttempts = await readNumber(ctx, 'comms.max_send_attempts');
    if (!maxAttempts.ok) return maxAttempts;
    let sent = 0;
    let retried = 0;
    let failed = 0;
    return ctx.asWriter('comms', async (w) => {
      for (const r of input.results) {
        const m = await messageById(w, r.messageId);
        if (!m || m.status !== 'sending') continue;
        if (r.outcome === 'accepted' && r.providerMessageId !== null) {
          await setStatus(w, m.id, ['sending'], 'sent', { providerMessageId: r.providerMessageId, sent: true, provider: 'resend' });
          await insertDelivery(w, { messageId: m.id, event: 'queued', provider: 'resend', occurredAt: ctx.now, detail: { http_status: r.httpStatus } });
          // Visitor emails have no user id; the event contract requires one, so visitor sends are recorded in deliveries only [decided in build: contract shape].
          if (m.recipientUserId === null) { sent += 1; continue; }
          const e = await ctx.emit(CommsMessageSent, { message_id: formatTypedId('msg', m.id), channel: 'email', type_key: m.typeKey, recipient_user_id: m.recipientUserId, subject_type: m.subjectType, subject_id: m.subjectId ?? m.id, ...(m.decisionRecordId ? { decision_record_id: m.decisionRecordId } : {}) }, { aggregateId: m.id, decisionRecordId: m.decisionRecordId, tenantId: m.recipientLabOrgId });
          if (!e.ok) return e;
          sent += 1;
          continue;
        }
        await releaseBudget(w, 1, r.reservedAt);
        if (r.outcome === 'retryable' && m.attemptCount < maxAttempts.value) {
          await setStatus(w, m.id, ['sending'], 'queued', { scheduledFor: sendRetryAt(ctx.now, m.attemptCount), reason: 'provider_retry' });
          retried += 1;
          continue;
        }
        await setStatus(w, m.id, ['sending'], 'failed', { reason: 'provider_permanent' });
        await insertDelivery(w, { messageId: m.id, event: 'failed', provider: 'resend', occurredAt: ctx.now, detail: { http_status: r.httpStatus } });
        const e = await ctx.emit(CommsMessageFailed, { message_id: formatTypedId('msg', m.id), priority_class: m.priorityClass, type_key: m.typeKey, reason: r.outcome === 'permanent' ? 'provider_permanent' : 'attempts_exhausted', subject_type: m.subjectType, subject_id: m.subjectId }, { aggregateId: m.id, tenantId: m.recipientLabOrgId });
        if (!e.ok) return e;
        failed += 1;
      }
      return ok({ sent, retried, failed });
    });
  },
});
