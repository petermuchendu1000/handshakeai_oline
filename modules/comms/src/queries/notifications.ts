/** E-55 and E-48 queries (22 §5.2): ListNotifications, GetNotificationPreferences, GetDeliverabilityStatus. */
import { GetDeliverabilityStatus, GetNotificationPreferences, ListNotifications } from '@pantheons/contracts/comms';
import { defineQuery, ok } from '@pantheons/kernel';
import { CATALOGUE_ROWS, LAB_CATEGORIES, PRACTITIONER_CATEGORIES, type Category, type Channel } from '../domain/catalogue';
import { isLockedCell } from '../domain/channels';
import { allTypes } from '../infra/catalogue-repo';
import { listNotifications } from '../infra/messages-repo';
import { lastDeliveryProblem, preferencesOf, quietHoursOf, suppressedMessageCount } from '../infra/settings-repo';
import { GetContactPointConsents } from '../infra/upstream';
import { hasAnyStaffRole, isSignedIn } from '../commands/authorize';

export const listNotificationsQuery = defineQuery(ListNotifications, {
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const rows = await listNotifications(ctx.tx, input.host, input.limit);
    const items = rows
      .filter((r) => input.group === undefined || r.inAppGroup === input.group)
      .map((r) => ({ id: r.id, messageRef: r.messageRef, typeKey: r.typeKey, group: r.inAppGroup, title: r.title, summary: r.summary, targetRoute: r.targetRoute, tone: r.tone as 'standing', status: r.status, withdrawnReason: r.withdrawnReason, isActionNeeded: r.isActionNeeded, createdAt: r.createdAt.toISOString() }));
    const byGroup: Record<string, number> = {};
    for (const r of rows) if (r.status === 'unread') byGroup[r.inAppGroup] = (byGroup[r.inAppGroup] ?? 0) + 1;
    return ok({
      items,
      counts: { unread: rows.filter((r) => r.status === 'unread').length, actionNeeded: rows.filter((r) => r.inAppGroup === 'action_needed' && (r.status === 'unread' || r.status === 'read')).length, byGroup },
    });
  },
});

const CHANNELS: readonly Channel[] = ['in_app', 'email', 'sms', 'push'];

export const getNotificationPreferencesQuery = defineQuery(GetNotificationPreferences, {
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const userId = ctx.actor.userId as string;
    const [prefs, quiet, types, flags] = await Promise.all([preferencesOf(ctx.tx, userId), quietHoursOf(ctx.tx, userId), allTypes(ctx.tx), ctx.flags.evaluate(['comms.push', 'comms.sms'])]);
    const consents = await ctx.query(GetContactPointConsents, ctx.tx, { userId });
    const smsVerified = consents.ok && consents.value.smsVerified;
    const categories: readonly Category[] = input.audience === 'lab_member' ? LAB_CATEGORIES : input.audience === 'staff' ? ['staff_alert', 'security'] : PRACTITIONER_CATEGORIES;
    const audienceOf = (a: string) => a === input.audience || a === 'any';
    const projectId = input.projectId ?? null;
    const out = categories
      .map((category) => {
        const ofCategory = types.filter((t) => t.status === 'active' && t.category === category && audienceOf(t.audience));
        const source = ofCategory.length > 0 ? ofCategory : CATALOGUE_ROWS.filter((t) => t.category === category && audienceOf(t.audience));
        const cells = CHANNELS.map((channel) => {
          const offered = source.some((t) => t.allowedChannels.includes(channel));
          const locked = isLockedCell(types, category, channel);
          const pref = prefs.find((p) => p.category === category && p.channel === channel && p.projectId === projectId) ?? prefs.find((p) => p.category === category && p.channel === channel && p.projectId === null);
          const def = source.some((t) => t.defaultChannels.includes(channel));
          const v1Off = (channel === 'push' && flags['comms.push'] !== true) || (channel === 'sms' && flags['comms.sms'] !== true);
          const unavailableReason = !offered ? ('not_offered' as const) : v1Off ? ('v1_not_live' as const) : channel === 'sms' && !smsVerified ? ('phone_not_verified' as const) : null;
          return { channel, isEnabled: locked || (pref ? pref.isEnabled : def), isLocked: locked, isAvailable: unavailableReason === null, unavailableReason, digest: pref?.digest ?? 'off' };
        });
        return { category, digestible: source.some((t) => t.digestible), hasLockedChannels: cells.some((c) => c.isLocked), cells };
      })
      .filter((c) => c.cells.some((x) => x.unavailableReason !== 'not_offered'));
    return ok({
      categories: out,
      quietHours: { isEnabled: quiet?.isEnabled ?? true, startLocal: quiet?.startLocal ?? '21:00', endLocal: quiet?.endLocal ?? '08:00', timeZone: quiet?.timeZone ?? ctx.actor.timeZone },
      channelsVerified: { email: consents.ok ? consents.value.emailVerified : true, sms: smsVerified, push: consents.ok && consents.value.pushSubscribed },
    });
  },
});

export const getDeliverabilityStatusQuery = defineQuery(GetDeliverabilityStatus, {
  authorize: (actor, input) => (input.userId === undefined ? isSignedIn(actor) : hasAnyStaffRole(actor, ['support_agent', 'comms_editor']) || actor.kind === 'system'),
  handler: async (ctx, input) => {
    const userId = input.userId ?? (ctx.actor.userId as string);
    const problem = await lastDeliveryProblem(ctx.tx, userId);
    const since = new Date(Date.parse(ctx.now) - 30 * 86400_000).toISOString();
    const suppressed = await suppressedMessageCount(ctx.tx, userId, since);
    return ok({
      emailReachable: problem === null || problem.event !== 'bounced',
      lastProblem: problem ? { channel: problem.channel, event: problem.event, occurredAt: problem.occurredAt.toISOString() } : null,
      suppressedMessagesLast30Days: suppressed,
    });
  },
});
