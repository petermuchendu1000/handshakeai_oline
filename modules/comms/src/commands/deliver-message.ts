/**
 * comms.DeliverMessage (22 §3.2, §4.3, §4.4): the transaction before the provider call. For each due email it applies
 * quiet hours, digests and the send budget (deferring with `scheduled_for`), resolves the current verified address
 * from 10 (22 §10.2 "recipient changes email between queue and send"), applies suppressions, reserves budget, moves the
 * message to `sending` and opens a reply route for ticket messages. The flow then calls Resend outside any
 * transaction and records the outcome with comms.RecordSendResults.
 */
import { defineCommand, ok, webCryptoRandom, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { isRightsType } from '../domain/catalogue';
import { isInQuietHours, nextUtcDayStart, nextUtcMonthStart, quietHoursEnd } from '../domain/channels';
import { bytesToBase64Url } from '../domain/crypto';
import { sha256Hex } from '../domain/render';
import { ensureBudgetRows, reserveBudget } from '../infra/budget-repo';
import { insertReplyRoute } from '../infra/inbound-repo';
import { dueEmailMessages, messageById, setStatus, type QueuedMessage } from '../infra/messages-repo';
import { readNumbers } from '../infra/parameters';
import { callFactsQuery, deliveryAddress } from '../infra/recipients';
import { typeById } from '../infra/catalogue-repo';
import { activeSuppression, preferencesOf, quietHoursOf } from '../infra/settings-repo';
import { isCommsSystem } from './authorize';
import { REPLYABLE_TYPES } from './notify-core';

export const DELIVER_MESSAGES_JOB = 'comms.deliver_messages';

export const sendableSchema = z.object({
  messageId: z.uuid(),
  ref: z.string(),
  typeKey: z.string(),
  category: z.string(),
  isRights: z.boolean(),
  to: z.string(),
  recipientUserId: z.uuid().nullable(),
  recipientKind: z.enum(['practitioner', 'lab_member', 'staff', 'visitor']),
  subject: z.string(),
  preheader: z.string().nullable(),
  textBody: z.string(),
  htmlBody: z.string().nullable(),
  /** Raw reply token for the Reply-To address; only its hash is stored (22 §2.2 `reply_routes`). */
  replyToken: z.string().nullable(),
  reservedAt: z.string(),
});
export type Sendable = z.infer<typeof sendableSchema>;

export const DeliverMessage = defineCommand({
  name: 'comms.DeliverMessage',
  input: z.object({ messageIds: z.array(z.uuid()).max(100).optional(), batchSize: z.number().int().min(1).max(100).default(50) }),
  output: z.object({ sendable: z.array(sendableSchema), deferred: z.number().int(), suppressed: z.number().int(), cancelled: z.number().int() }),
  consequential: false,
  errors: ['COMMS.BUDGET_EXHAUSTED', 'COMMS.PROVIDER_UNAVAILABLE'],
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    const params = await readNumbers(ctx, ['comms.resend_daily_limit', 'comms.resend_monthly_limit', 'comms.resend_daily_reserve', 'comms.resend_nudge_headroom', 'comms.budget_alert_bps', 'comms.upgrade_day_sends', 'comms.upgrade_month_sends', 'comms.reply_route_days']);
    if (!params.ok) return params;
    const p = params.value;
    return ctx.asWriter('comms', async (w) => {
      await ensureBudgetRows(w, ctx.now, p['comms.resend_daily_limit'], p['comms.resend_monthly_limit'], p['comms.resend_daily_reserve']);
      let candidates: QueuedMessage[];
      if (input.messageIds && input.messageIds.length > 0) {
        candidates = (await Promise.all(input.messageIds.map((id) => messageById(w, id)))).filter((m): m is QueuedMessage => m !== null && m.status === 'queued' && m.channel === 'email' && (m.scheduledFor === null || m.scheduledFor.getTime() <= Date.parse(ctx.now)));
      } else {
        candidates = await dueEmailMessages(w, input.batchSize);
      }
      const sendable: Sendable[] = [];
      let deferred = 0;
      let suppressed = 0;
      let cancelled = 0;
      for (const m of candidates) {
        const rights = isRightsType({ commitments: m.commitments });
        let timeZone = m.timeZone;
        let address: string | null = null;
        let addressSha: string | null = m.toAddressSha256;
        let contactPointId: string | null = null;
        if (m.recipientUserId !== null) {
          const found = await deliveryAddress(ctx.query, ctx.tx, m.recipientUserId);
          if (!found.ok) return found;
          if (found.value === null) {
            await setStatus(w, m.id, ['queued'], 'cancelled', { reason: 'recipient_closed' });
            cancelled += 1;
            continue;
          }
          address = found.value.address;
          addressSha = found.value.addressSha256;
          contactPointId = found.value.contactPointId;
          timeZone = found.value.timeZone;
        } else {
          address = await visitorAddress(ctx, m);
        }
        if (address === null || addressSha === null) {
          // No verified address: the email is not sent (22 §3.2); the in-app copy already exists and A-01 counts it.
          await setStatus(w, m.id, ['queued'], 'cancelled', { reason: 'no_verified_address' });
          suppressed += 1;
          continue;
        }
        const suppression = await activeSuppression(w, 'email', addressSha);
        if (suppression && (suppression.scope === 'all' || !rights)) {
          await setStatus(w, m.id, ['queued'], 'cancelled', { reason: 'address_suppressed', toAddressSha256: addressSha });
          suppressed += 1;
          continue;
        }
        if (m.respectsQuietHours && m.recipientUserId !== null) {
          const q = await quietHoursOf(w, m.recipientUserId);
          const quiet = { isEnabled: q?.isEnabled ?? true, startLocal: q?.startLocal ?? '21:00', endLocal: q?.endLocal ?? '08:00', timeZone: q?.timeZone ?? timeZone };
          if (isInQuietHours(ctx.now, quiet)) {
            await setStatus(w, m.id, ['queued'], 'deferred', { reason: 'quiet_hours', scheduledFor: quietHoursEnd(ctx.now, quiet) });
            deferred += 1;
            continue;
          }
        }
        if (m.digestible && m.recipientUserId !== null) {
          const prefs = await preferencesOf(w, m.recipientUserId);
          const pref = prefs.find((x) => x.category === m.category && x.channel === 'email');
          if (pref && pref.digest !== 'off') {
            await setStatus(w, m.id, ['queued'], 'deferred', { reason: 'digest', scheduledFor: nextUtcDayStart(ctx.now) });
            deferred += 1;
            continue;
          }
        }
        const budget = await reserveBudget(w, { priorityClass: m.priorityClass, count: 1, nudgeHeadroom: p['comms.resend_nudge_headroom'], atIso: ctx.now, alertBps: p['comms.budget_alert_bps'], upgradeDaySends: p['comms.upgrade_day_sends'], upgradeMonthSends: p['comms.upgrade_month_sends'] });
        if (!budget.allowed) {
          await setStatus(w, m.id, ['queued'], 'deferred', { reason: budget.reason ?? 'budget_day', scheduledFor: budget.reason === 'budget_month' ? nextUtcMonthStart(ctx.now) : nextUtcDayStart(ctx.now) });
          deferred += 1;
          continue;
        }
        const moved = await setStatus(w, m.id, ['queued'], 'sending', { attemptCountDelta: 1, toAddressSha256: addressSha, contactPointId });
        if (!moved) continue;
        let replyToken: string | null = null;
        if (REPLYABLE_TYPES.has(m.typeKey) && m.subjectType === 'ticket' && m.subjectId !== null) {
          replyToken = bytesToBase64Url(webCryptoRandom.bytes(24));
          const expiresAt = new Date(Date.parse(ctx.now) + p['comms.reply_route_days'] * 86400_000).toISOString();
          await insertReplyRoute(w, { tokenSha256: await sha256Hex(replyToken), messageId: m.id, targetId: m.subjectId, allowedSenderSha256: addressSha, expiresAt });
        }
        sendable.push({ messageId: m.id, ref: m.ref, typeKey: m.typeKey, category: m.category, isRights: rights, to: address, recipientUserId: m.recipientUserId, recipientKind: m.recipientKind, subject: m.subject ?? 'Pantheons AI', preheader: m.preheader, textBody: m.textBody, htmlBody: m.htmlBody, replyToken, reservedAt: ctx.now });
      }
      return ok({ sendable, deferred, suppressed, cancelled });
    });
  },
});

/** Visitors' addresses come from the type's facts query at send time (never stored in the event, 22 §2.2). */
async function visitorAddress(ctx: CommandContext, m: QueuedMessage): Promise<string | null> {
  const type = await typeById(ctx.tx, m.typeId);
  if (!type) return null;
  const r = await callFactsQuery(ctx.query, ctx.tx, type.factsQuery, { purpose: 'recipients', typeKey: m.typeKey, event: null, subject: m.subjectType && m.subjectId ? { type: m.subjectType, id: m.subjectId } : null, recipientUserId: null });
  if (!r.ok) return null;
  const match = (r.value.recipients ?? []).find((x) => x.userId === null && x.emailSha256 === m.toAddressSha256);
  return match?.email ?? null;
}
