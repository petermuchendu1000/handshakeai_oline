/**
 * `standing.remind_response_window` (18 §7, hourly): `standing.account_review.response_due_soon` once per review,
 * `standing.response_reminder_days_before` days before `respond_by_at`, for reviews still open with no appeal; 22
 * sends the reminder by the practitioner's chosen channel. The outbox is the job's record (idempotent).
 */
import { StandingAccountReviewResponseDueSoon } from '@pantheons/contracts/standing';
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { reviewsDueSoon } from '../infra/case-repo';
import { readNumber } from '../infra/parameters';
import { arv } from './shared';

export const REMIND_RESPONSE_WINDOW_JOB = 'standing.remind_response_window';

export const RemindResponseWindow = defineCommand({
  name: 'standing.RemindResponseWindow',
  consequential: false,
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ reminded: z.number().int() }),
  authorize: (actor) => isSystem(actor, REMIND_RESPONSE_WINDOW_JOB),
  handler: async (ctx, input) => {
    const days = await readNumber(ctx, 'standing.response_reminder_days_before');
    if (!days.ok) return days;
    const due = await reviewsDueSoon(ctx.tx, days.value, input.batchSize);
    let reminded = 0;
    for (const r of due) {
      const sent = await sqlOf(ctx.tx)`select 1 from platform.outbox_events where type = 'standing.account_review.response_due_soon' and aggregate_id = ${r.id}`;
      if (sent.length > 0) continue;
      const e = await ctx.asWriter('standing', () => ctx.emit(StandingAccountReviewResponseDueSoon, { account_review_id: arv(r.id), respond_by_at: r.respond_by_at }, { aggregateId: r.id, subjectPractitionerId: r.practitioner_id }));
      if (!e.ok) return e;
      reminded += 1;
    }
    return ok({ reminded });
  },
});
