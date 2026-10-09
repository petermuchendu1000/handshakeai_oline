/**
 * comms.SendTestMessage (22 §5.1; A-30 "send test"): renders a version (draft allowed) with the synthetic sample set
 * and queues it to the actor's own staff address only, class p4, `status_reason = test`.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { bodyHash, renderMessage, sampleFacts } from '../domain/render';
import { insertBody, insertMessage } from '../infra/messages-repo';
import { versionById } from '../infra/templates-repo';
import { hasAnyStaffRole } from './authorize';
import { APP_ORIGINS } from './notify-core';

export const SendTestMessage = defineCommand({
  name: 'comms.SendTestMessage',
  input: z.object({ templateVersionId: z.uuid(), sampleDataSet: z.literal('sample').default('sample'), recipientUserId: z.uuid().optional() }),
  output: z.object({ messageId: z.uuid(), ref: z.string() }),
  consequential: false,
  errors: [COMMS_ERRORS.testRecipientNotSelf.code],
  authorize: (actor) => hasAnyStaffRole(actor, ['comms_editor', 'content_designer', 'legal_approver']),
  handler: async (ctx, input) => {
    if (input.recipientUserId && input.recipientUserId !== ctx.actor.userId) return fail(COMMS_ERRORS.testRecipientNotSelf);
    const v = await versionById(ctx.tx, input.templateVersionId);
    if (v === null) return fail(COMMS_ERRORS.notFound);
    if (v.channel !== 'email') return fail({ ...COMMS_ERRORS.invalidState, details: { reason: 'email_only' } });
    const rendered = renderMessage({ version: v, facts: sampleFacts(v.declaredVariables), locale: 'en', timeZone: ctx.actor.timeZone, origin: APP_ORIGINS.ops, factsAsOf: ctx.now });
    const sha = await bodyHash(rendered);
    return ctx.asWriter('comms', async (w) => {
      const bodyId = await insertBody(w, { bodySha256: sha, subject: `[Test] ${rendered.subject ?? ''}`.slice(0, 200), preheader: rendered.preheader, textBody: rendered.textBody, htmlBody: rendered.htmlBody, facts: rendered.facts, factsAsOf: ctx.now, renderedAt: ctx.now });
      const m = await insertMessage(w, {
        notificationTypeId: v.typeId, templateVersionId: v.id, channel: 'email', priorityClass: 'p4_bulk', recipientUserId: ctx.actor.userId, recipientKind: 'staff',
        recipientPractitionerId: null, recipientLabOrgId: null, contactPointId: null, toAddressSha256: null, locale: 'en', timeZone: ctx.actor.timeZone,
        triggeringEventId: null, triggeringEventType: null, subjectType: null, subjectId: null, decisionRecordId: null, dedupeKey: `test:${v.id}:${ctx.now}`,
        targetRoute: rendered.targetRoute, bodyId, status: 'queued', statusReason: 'test', scheduledFor: null, provider: null,
      });
      if (m === null) return fail(COMMS_ERRORS.invalidState);
      return ok({ messageId: m.id, ref: m.ref });
    });
  },
});
