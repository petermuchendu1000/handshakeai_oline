/**
 * pay.EnforceHoldLimits (job `pay.enforce_hold_limits`, every 15 minutes, critical; 17 §7; C5, X4; PAY-I11, PAY-I28):
 * releases (non-consequential as a sweep; every release records its own DR `PAY-HOLD/release`) every active hold whose basis closed without a fraud finding, every T&S-case hold
 * with no account review after `C5.hold_max_unnotified_hours`, and every hold whose review clock breached without a
 * renewal (`C5.hold_breach_action = auto_release_unless_renewed`, R-106). An unreadable parameter skips only its rule.
 */
import { defineCommand, isSystem, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { autoReleaseReason } from '../domain/holds-disputes';
import { q } from '../infra/db';
import { getHold, releaseHoldLines } from './_holds';
import { guarded, numberParam } from './_shared';

export const ENFORCE_HOLD_LIMITS_JOB = 'pay.enforce_hold_limits';

export const EnforceHoldLimits = defineCommand({
  name: 'pay.EnforceHoldLimits',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ released: z.number().int().nonnegative(), checked: z.number().int().nonnegative() }),
  consequential: false,
  commitments: ['C5'],
  authorize: (actor) => isSystem(actor, ENFORCE_HOLD_LIMITS_JOB),
  handler: (ctx, input) =>
    guarded(async () => {
      const maxHours = await numberParam(ctx, 'C5.hold_max_unnotified_hours');
      const rows = await q(ctx.tx)<{ id: string; basis_type: 'account_review' | 'ts_case' | 'pay_dispute' | 'review'; activated_at: Date | null; closed: boolean; breached: boolean; extended: boolean }[]>`
        select h.id, h.basis_type, h.activated_at,
               pay.hold_basis_closed(h.basis_type, h.basis_id) as closed,
               coalesce(c.status = 'breached' or (c.status = 'running' and c.due_at < ${ctx.now}::timestamptz), false) as breached,
               exists (select 1 from platform.sla_clock_events e where e.clock_id = h.hold_sla_clock_id and e.event_type = 'extended') as extended
          from pay.holds h left join platform.sla_clocks c on c.id = h.hold_sla_clock_id
         where h.status = 'active' order by h.activated_at limit ${input.batchSize}`;
      let released = 0;
      const decisions: string[] = [];
      for (const r of rows) {
        const reason = autoReleaseReason({ status: 'active', basisType: r.basis_type, basisClosedWithoutFinding: r.closed, activatedAt: r.activated_at?.toISOString() ?? null, linkedToAccountReview: r.basis_type !== 'ts_case', slaBreached: r.breached, renewedOnce: r.extended, now: ctx.now, maxUnnotifiedHours: maxHours.ok ? maxHours.value : null });
        if (reason === null) continue;
        const hold = await getHold(ctx.tx, r.id);
        if (!hold) continue;
        const res = await ctx.asWriter('pay', async (w) => {
          const dr = await ctx.recordDecision({ action: 'PAY-HOLD/release', reasonCode: `PAY-HOLD/${reason}`, reasoning: `Released automatically: ${reason.replace(/_/g, ' ')} (C5, X4).`, subject: { type: 'pay_hold', id: hold.id }, subjectPractitionerId: hold.practitionerId, commitments: ['C5'], proposedByRule: `pay.enforce_hold_limits:${reason}` });
          if (!dr.ok) return dr;
          decisions.push(toUuid(dr.value.decisionRecordId));
          return releaseHoldLines(ctx, w, hold, null, toUuid(dr.value.decisionRecordId));
        });
        if (!res.ok) return res;
        released += 1;
      }
      return ok({ released, checked: rows.length });
    }),
});
