/**
 * comms.ReceiveInboundEmail (22 §4.8, §5.1; 35 R-149): a parsed inbound email (fetched from Resend's Receiving API by
 * the flow, quoted history stripped, sender hashed with 10's keyed hash) is matched to a per-message reply route or
 * the static support route, checked for expiry, sender and spam score, stored once, and handed to 24 as
 * comms.inbound_reply.received. Invalid mail is stored `rejected` with its reason; the flow sends at most one
 * automatic reply per sender per day. System only.
 */
import { CommsInboundReplyReceived } from '@pantheons/contracts/comms';
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { MAX_INBOUND_TEXT, STATIC_SUPPORT_ADDRESS } from '../domain/inbound';
import { ensureBudgetRows, reserveBudget } from '../infra/budget-repo';
import { readNumbers } from '../infra/parameters';
import { insertInbound, rejectedTodayFrom, routeByStaticAddress, routeByTokenHash } from '../infra/inbound-repo';
import { isCommsSystem } from './authorize';

const sha = z.string().regex(/^[0-9a-f]{64}$/);

export const ReceiveInboundEmail = defineCommand({
  name: 'comms.ReceiveInboundEmail',
  input: z.object({
    webhookInboxId: z.uuid(),
    replyTokenSha256: sha.nullable(),
    toStatic: z.boolean(),
    fromAddressSha256: sha,
    threadKey: sha.nullable(),
    textBody: z.string(),
    sizeBytes: z.number().int().nonnegative(),
    spamScore: z.number().nonnegative(),
    receivedAt: z.string(),
  }),
  output: z.object({ inboundMessageId: z.uuid(), status: z.enum(['routed', 'rejected']), rejectReason: z.string().nullable(), sendAutoReply: z.boolean() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    let routeId: string | null = null;
    let reject: 'no_route' | 'route_expired' | 'sender_mismatch' | 'spam' | 'too_large' | null = null;
    let targetType: 'ticket' | 'support_inbox' = 'support_inbox';
    let targetId: string | null = null;
    if (input.replyTokenSha256 !== null) {
      const route = await routeByTokenHash(ctx.tx, input.replyTokenSha256);
      if (route === null) reject = 'no_route';
      else if (route.revokedAt !== null || (route.expiresAt !== null && route.expiresAt.getTime() < Date.parse(input.receivedAt))) reject = 'route_expired';
      else if (route.allowedSenderSha256 !== null && route.allowedSenderSha256 !== input.fromAddressSha256) reject = 'sender_mismatch';
      routeId = route?.id ?? null;
      targetType = 'ticket';
      targetId = route?.targetId ?? null;
    } else if (input.toStatic) {
      const route = await routeByStaticAddress(ctx.tx, STATIC_SUPPORT_ADDRESS);
      if (route === null) reject = 'no_route';
      else if (route.spamScoreThreshold !== null && input.spamScore > route.spamScoreThreshold) reject = 'spam';
      routeId = route?.id ?? null;
    } else {
      reject = 'no_route';
    }
    if (reject === null && (input.sizeBytes > 10_000_000 || input.textBody.length > MAX_INBOUND_TEXT)) reject = 'too_large';
    if (reject === null && routeId === null) reject = 'no_route';
    const previousRejections = reject !== null ? await rejectedTodayFrom(ctx.tx, input.fromAddressSha256) : 0;
    return ctx.asWriter('comms', async (w) => {
      const stored = await insertInbound(w, {
        webhookInboxId: input.webhookInboxId,
        replyRouteId: reject === 'no_route' ? null : routeId,
        threadKey: input.threadKey,
        fromAddressSha256: input.fromAddressSha256,
        textBody: input.textBody.slice(0, MAX_INBOUND_TEXT),
        status: reject === null ? 'routed' : 'rejected',
        rejectReason: reject,
        receivedAt: input.receivedAt,
      });
      if (reject === null && stored.created) {
        const e = await ctx.emit(
          CommsInboundReplyReceived,
          { inbound_message_id: formatTypedId('inb', stored.id), target_type: targetType, ...(targetId ? { target_id: targetId } : {}), ...(input.threadKey ? { thread_key: input.threadKey } : {}), received_at: input.receivedAt },
          { aggregateId: stored.id },
        );
        if (!e.ok) return e;
      }
      let sendAutoReply = reject !== null && reject !== 'spam' && stored.created && previousRejections === 0;
      // Inbound mail counts against the Resend quota like our sends (22 §4.3, 35 R-150): it is counted in the p0 class,
      // which is admitted up to the full limit; the automatic reply needs a transactional slot of its own.
      const p = await readNumbers(ctx, ['comms.resend_daily_limit', 'comms.resend_monthly_limit', 'comms.resend_daily_reserve', 'comms.resend_nudge_headroom', 'comms.budget_alert_bps', 'comms.upgrade_day_sends', 'comms.upgrade_month_sends']);
      if (!p.ok) sendAutoReply = false;
      else if (stored.created) {
        const v = p.value;
        const common = { nudgeHeadroom: v['comms.resend_nudge_headroom'], atIso: ctx.now, alertBps: v['comms.budget_alert_bps'], upgradeDaySends: v['comms.upgrade_day_sends'], upgradeMonthSends: v['comms.upgrade_month_sends'] };
        await ensureBudgetRows(w, ctx.now, v['comms.resend_daily_limit'], v['comms.resend_monthly_limit'], v['comms.resend_daily_reserve']);
        await reserveBudget(w, { priorityClass: 'p0_auth_security', count: 1, ...common });
        if (sendAutoReply) sendAutoReply = (await reserveBudget(w, { priorityClass: 'p2_transactional', count: 1, ...common })).allowed;
      }
      return ok({ inboundMessageId: stored.id, status: reject === null ? ('routed' as const) : ('rejected' as const), rejectReason: reject, sendAutoReply });
    });
  },
});
