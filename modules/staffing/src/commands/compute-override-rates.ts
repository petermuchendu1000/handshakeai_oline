/**
 * staffing.ComputeOverrideRates, job `staffing.compute_override_rates` (weekly, 14 §4.5.6 F9): the share of offers
 * sent out of order (a higher-ranked candidate skipped) per delivery lead and per panel, shown on A-08 and A-01. A
 * share above `staffing.override_rate_alert_bps` is written to the audit log for review; nobody is ranked by it.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { readNumber, sql } from '../infra/db';

export const ComputeOverrideRates = defineCommand({
  name: 'staffing.ComputeOverrideRates',
  input: z.object({}),
  output: z.object({ leads: z.number().int(), alerts: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    const alert = await readNumber(ctx, 'staffing.override_rate_alert_bps');
    if (!alert.ok) return alert;
    const rows = await sql(ctx.tx)<{ decided_by: string; skipped: number; offered: number }[]>`
      select decided_by, count(*) filter (where status = 'skipped')::int as skipped, count(*) filter (where status = 'offered')::int as offered
        from staffing.match_candidates where decided_at >= ${ctx.now}::timestamptz - interval '7 days' and decided_by is not null group by decided_by`;
    let alerts = 0;
    for (const r of rows) {
      const share = r.offered === 0 ? 0 : Math.floor((r.skipped * 10_000) / r.offered);
      if (share > alert.value) {
        alerts += 1;
        await ctx.recordAudit({ action: 'view', objectType: 'override_rate', objectId: null, subjectUserId: r.decided_by, details: { share_bps: share, skipped: r.skipped, offered: r.offered } });
      }
    }
    return ok({ leads: rows.length, alerts });
  },
});
