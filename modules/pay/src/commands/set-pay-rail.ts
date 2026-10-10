/**
 * pay.SetPayRail (17 §4.14; A-20; C20, TERMS-CHANGE): a finance_approver and a legal_approver add or change a rail
 * (country, fees, speed, status). Retiring requires `retire_on ≥ today + C5.rail_change_notice_days`. A change
 * records a DR [TERMS-CHANGE] and `pay.pay_rail.changed` (30-day notices to payees on the rail).
 */
import { PayPayRailChanged } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { canApproveRates } from '../domain/authz';
import { newId, q } from '../infra/db';
import { PAY_ERRORS } from '../domain/errors';
import { guarded, numberParam, payFail } from './_shared';

const uuid = z.uuid();

export const SetPayRail = defineCommand({
  name: 'pay.SetPayRail',
  input: z.object({
    payRailId: uuid.nullable().default(null), countryCode: z.string().regex(/^[A-Z]{2}$/), rail: z.enum(['stripe_connect', 'stripe_global_payouts', 'wise']),
    providerAccountId: uuid, sourceCurrency: z.string().regex(/^[A-Z]{3}$/), payoutCurrency: z.string().regex(/^[A-Z]{3}$/),
    feeFormula: z.record(z.string(), z.unknown()), feeBorneBy: z.enum(['platform', 'practitioner']).default('platform'),
    speedMinBusinessDays: z.number().int().nonnegative(), speedMaxBusinessDays: z.number().int().nonnegative(), priority: z.number().int().min(1).default(1),
    status: z.enum(['planned', 'active', 'suspended', 'retiring', 'retired']), retireOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    reasoning: z.string().min(10).max(4000), secondApproverUserId: uuid,
  }),
  output: z.object({ payRailId: uuid, decisionRecordId: uuid.nullable() }),
  consequential: true,
  reasonFamily: 'TERMS-CHANGE',
  errors: [PAY_ERRORS.secondApproverRequired.code, PAY_ERRORS.validation.code],
  authorize: (actor) => canApproveRates(actor),
  handler: (ctx, input) =>
    guarded<{ payRailId: string; decisionRecordId: string | null }>(async () => {
      if (input.secondApproverUserId === ctx.actor.userId) return payFail('secondApproverRequired');
      if (input.status === 'retiring') {
        const notice = await numberParam(ctx, 'C5.rail_change_notice_days');
        if (!notice.ok) return notice;
        const earliest = new Date(Date.parse(ctx.now) + notice.value * 86_400_000).toISOString().slice(0, 10);
        if (input.retireOn === null || input.retireOn < earliest) return payFail('validation', { reason: 'retire_on_too_soon', earliest });
      }
      const railId = input.payRailId ?? newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({ action: 'RATE/rail_change', reasonCode: 'RATE/rail_change', reasoning: input.reasoning, subject: { type: 'pay_rail', id: railId }, commitments: ['C20'], secondApproverUserId: input.secondApproverUserId, facts: { country: input.countryCode, rail: input.rail, status: input.status } });
        if (!dr.ok) return dr;
        const sql = q(w);
        await sql`insert into pay.pay_rails (id, country_code, rail, provider_account_id, source_currency, payout_currency, fee_formula, fee_borne_by, speed_min_business_days, speed_max_business_days, priority, status, retire_on, change_dr_id)
          values (${railId}, ${input.countryCode}, ${input.rail}, ${input.providerAccountId}, ${input.sourceCurrency}, ${input.payoutCurrency}, ${sql.json(input.feeFormula as never)}, ${input.feeBorneBy}, ${input.speedMinBusinessDays}, ${input.speedMaxBusinessDays}, ${input.priority}, ${input.status}, ${input.retireOn}, ${input.status === 'planned' ? null : toUuid(dr.value.decisionRecordId)})
          on conflict (id) do update set fee_formula = excluded.fee_formula, fee_borne_by = excluded.fee_borne_by, speed_min_business_days = excluded.speed_min_business_days, speed_max_business_days = excluded.speed_max_business_days, priority = excluded.priority, status = excluded.status, retire_on = excluded.retire_on, change_dr_id = excluded.change_dr_id`;
        await ctx.recordAudit({ action: 'config_change', objectType: 'pay_rail', objectId: railId, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        const e = await ctx.emit(PayPayRailChanged, { pay_rail_id: formatTypedId('rail', railId), country_code: input.countryCode, status: input.status, ...(input.retireOn ? { retire_on: input.retireOn } : {}) }, { aggregateId: railId });
        if (!e.ok) return e;
        return ok({ payRailId: railId, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
