/**
 * staffing.NotifyWaitlist (14 §4.3 item 3; M-19 "one email when briefs open"). One `waitlist_notifications` row per
 * subscription per opening (unique, so a replay never sends twice), spread over days within
 * `staffing.max_waitlist_emails_per_day`, oldest confirmation first, so C2/C5 notices keep the email budget (§8).
 */
import { defineCommand, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingWaitlistNotified } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { scheduleNotifications } from '../domain/intake';
import { readNumber } from '../infra/db';
import { insertNotification, scheduledPerDay, subscribersToNotify } from '../infra/waitlist-repo';
import { todayIn } from './_shared';

export const NotifyWaitlist = defineCommand({
  name: 'staffing.NotifyWaitlist',
  input: z.object({
    triggerType: z.enum(['intake_opened', 'engagement_opened']),
    triggerRef: z.string().regex(/^(ins|eng)_[0-7][0-9A-HJKMNP-TV-Z]{25}$/),
    panelId: z.uuid(),
    /** Countries eligible for the opening (12 CheckEligibility, engagement eligible_countries); null = any. */
    countryCodes: z.array(z.string().regex(/^[A-Z]{2}$/)).nullable().default(null),
  }),
  output: z.object({ scheduled: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const perDay = await readNumber(ctx, 'staffing.max_waitlist_emails_per_day');
    if (!perDay.ok) return perDay;
    const subs = await subscribersToNotify(ctx.tx, input.panelId, input.countryCodes, input.triggerRef);
    if (subs.length === 0) return ok({ scheduled: 0 });
    const today = todayIn(ctx);
    const plan = scheduleNotifications(subs, perDay.value, today, await scheduledPerDay(ctx.tx, today));
    return ctx.asWriter('staffing', async (w) => {
      let scheduled = 0;
      for (const { sub, day } of plan) {
        const e = await ctx.emit(
          StaffingWaitlistNotified,
          { subscription_id: formatTypedId('wls', sub.id), trigger_type: input.triggerType, trigger_ref: input.triggerRef, scheduled_for: day },
          { aggregateId: sub.id },
        );
        if (!e.ok) return e;
        if ((await insertNotification(w, { subscriptionId: sub.id, triggerType: input.triggerType, triggerRef: input.triggerRef, scheduledFor: day, outboxEventId: e.value.id })) !== null) scheduled += 1;
      }
      return ok({ scheduled });
    });
  },
});
