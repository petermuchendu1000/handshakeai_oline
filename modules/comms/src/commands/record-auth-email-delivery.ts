/**
 * comms.RecordAuthEmailDelivery (22 §5.1, §5.4; 35 R-165): on `iam.auth_email.sent`, record the p0 message with the
 * token-redacted body and count it against the send budget. The code and link are never stored (COM-14).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { authTypeKey, renderAuthEmail, AUTH_ACTION_TYPES } from '../domain/auth-email';
import { typeByKey } from '../infra/catalogue-repo';
import { ensureBudgetRows, reserveBudget } from '../infra/budget-repo';
import { insertBody, insertMessage } from '../infra/messages-repo';
import { readNumbers } from '../infra/parameters';
import { publishedVersion, versionById } from '../infra/templates-repo';
import { GetDeliveryAddress } from '../infra/upstream';
import { isCommsSystem } from './authorize';

export const RecordAuthEmailDelivery = defineCommand({
  name: 'comms.RecordAuthEmailDelivery',
  input: z.object({
    eventId: z.uuid(),
    userId: z.uuid().nullable(),
    actionType: z.enum(AUTH_ACTION_TYPES).default('magic_link'),
    templateVersionId: z.uuid().nullable(),
    providerMessageId: z.string().min(1),
    attemptId: z.string().min(1),
  }),
  output: z.object({ messageId: z.uuid().nullable(), recorded: z.boolean() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    const type = await typeByKey(ctx.tx, authTypeKey(input.actionType));
    if (type === null) return ok({ messageId: null, recorded: false });
    const pinned = input.templateVersionId ? await versionById(ctx.tx, input.templateVersionId) : null;
    const version = pinned && pinned.typeId === type.id ? pinned : await publishedVersion(ctx.tx, type.id, 'email');
    const params = await readNumbers(ctx, ['comms.resend_daily_limit', 'comms.resend_monthly_limit', 'comms.resend_daily_reserve', 'comms.resend_nudge_headroom', 'comms.budget_alert_bps', 'comms.upgrade_day_sends', 'comms.upgrade_month_sends']);
    if (!params.ok) return params;
    const p = params.value;
    let recipient: { userId: string | null; kind: 'practitioner' | 'lab_member' | 'staff' | 'visitor'; locale: string; timeZone: string } = { userId: null, kind: 'visitor', locale: 'en', timeZone: 'UTC' };
    if (input.userId) {
      const found = await ctx.query(GetDeliveryAddress, ctx.tx, { userId: input.userId, channel: 'in_app' });
      // Unknown to 10's directory (or not registered yet): kept as an unaddressed record, still counted (22 §4.4).
      if (found.ok && found.value) recipient = { userId: found.value.userId, kind: found.value.recipientKind, locale: found.value.locale, timeZone: found.value.timeZone };
    }
    return ctx.asWriter('comms', async (w) => {
      await ensureBudgetRows(w, ctx.now, p['comms.resend_daily_limit'], p['comms.resend_monthly_limit'], p['comms.resend_daily_reserve']);
      // The provider already accepted this email: count it; at the hard cap the counter refuses and the deferral is recorded.
      await reserveBudget(w, { priorityClass: 'p0_auth_security', count: 1, nudgeHeadroom: p['comms.resend_nudge_headroom'], atIso: ctx.now, alertBps: p['comms.budget_alert_bps'], upgradeDaySends: p['comms.upgrade_day_sends'], upgradeMonthSends: p['comms.upgrade_month_sends'] });
      if (version === null) return ok({ messageId: null, recorded: false });
      const rendered = await renderAuthEmail({ version, code: 'x', link: 'https://app.pantheonsai.com/auth', validMinutes: 0, locale: recipient.locale, senderLine: 'Because you asked to sign in.' });
      const r = rendered.redacted;
      const bodyId = await insertBody(w, { bodySha256: rendered.redactedSha256, subject: r.subject, preheader: r.preheader, textBody: r.textBody, htmlBody: r.htmlBody, facts: r.facts, factsAsOf: ctx.now, renderedAt: ctx.now });
      const message = await insertMessage(w, {
        notificationTypeId: type.id,
        templateVersionId: version.id,
        channel: 'email',
        priorityClass: 'p0_auth_security',
        recipientUserId: recipient.userId,
        recipientKind: recipient.kind,
        recipientPractitionerId: null,
        recipientLabOrgId: null,
        contactPointId: null,
        toAddressSha256: null,
        locale: recipient.locale,
        timeZone: recipient.timeZone,
        triggeringEventId: input.eventId,
        triggeringEventType: 'iam.auth_email.sent',
        subjectType: null,
        subjectId: null,
        decisionRecordId: null,
        dedupeKey: `auth:${input.attemptId}:${input.providerMessageId}`,
        targetRoute: null,
        bodyId,
        status: 'sent',
        statusReason: null,
        scheduledFor: null,
        provider: 'resend',
        providerMessageId: input.providerMessageId,
        sentAt: ctx.now,
      });
      return ok({ messageId: message?.id ?? null, recorded: message !== null });
    });
  },
});
