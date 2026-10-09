/**
 * staffing.PurgeUnconfirmedWaitlist, job `staffing.purge_unconfirmed_waitlist` (14 §3.4, §7; retention
 * `subscriber_contact`): hard-deletes unconfirmed subscriptions past their confirmation window and subscriptions
 * past `staffing.waitlist_retention_months` since confirmation or unsubscribe, as `app_retention`, with a deletion
 * receipt per run (notifications first: the append-only guard runs as the deleting role).
 */
import { PgTransaction } from '@pantheons/db';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { readNumber, sql } from '../infra/db';

export const PurgeUnconfirmedWaitlist = defineCommand({
  name: 'staffing.PurgeUnconfirmedWaitlist',
  input: z.object({}),
  output: z.object({ deleted: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    const months = await readNumber(ctx, 'staffing.waitlist_retention_months');
    if (!months.ok) return months;
    if (!(ctx.tx instanceof PgTransaction)) return ok({ deleted: 0 });
    const deleted = await ctx.tx.asRetention(async (r) => {
      const s = sql(r);
      const ids = await s<{ id: string }[]>`
        select id from staffing.waitlist_subscriptions
         where (status = 'pending_confirmation' and confirm_expires_at < ${ctx.now})
            or (status in ('confirmed','suppressed') and confirmed_at < ${ctx.now}::timestamptz - make_interval(months => ${months.value}))
            or (status = 'unsubscribed' and unsubscribed_at < ${ctx.now}::timestamptz - make_interval(months => ${months.value}))`;
      const list = ids.map((x) => x.id);
      if (list.length === 0) return 0;
      await s`delete from staffing.waitlist_notifications where subscription_id = any(${list}::uuid[])`;
      await s`delete from staffing.waitlist_subscriptions where id = any(${list}::uuid[])`;
      await s`select platform.record_deletion_receipt(p_kind => 'retention', p_owner_module => 'staffing',
        p_scope_digest_sha256 => platform.scope_digest(${list}::uuid[]), p_category_code => 'subscriber_contact', p_row_count => ${list.length})`;
      return list.length;
    });
    return ok({ deleted });
  },
});
