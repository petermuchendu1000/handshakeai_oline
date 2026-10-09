/**
 * pay.CalculateWindDown (17 §4.10, §5.2; C2, D-27; 35 R-102, R-103, R-105). `notice` mode is the only input to an
 * ending notice (14 fails closed when this fails, X8); `example` (offers, E-17) and `projection` (SOW clause, L-03)
 * return amounts labelled estimates, never accrued. Deterministic: `calculationSha256` is over inputs and result.
 */
import { CalculateWindDown } from '@pantheons/contracts/pay';
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { anyRole, isPaySystem } from '../domain/authz';
import { canonicalJson } from '../domain/canonical';
import { calculateWindDown, calculationInputs, WindDownError, type WindDownInputs } from '../domain/wind-down';
import { sha256Hex } from '../infra/db';
import { calculateNotice, expectedHoursRule } from '../commands/_wind-down';

function view(i: WindDownInputs, r: ReturnType<typeof calculateWindDown>, sha: string) {
  return {
    mode: i.mode, formulaVersion: 'wd_v1' as const, amountMinor: r.amountMinor.toString(), totalMinor: r.totalMinor.toString(), currency: i.currency,
    isEstimate: r.isEstimate, asOf: i.asOf, calculationSha256: sha,
    inputs: {
      noticeDaysRequired: i.noticeDaysRequired, noticeDaysGiven: i.noticeDaysGiven, shortfallDays: r.shortfallDays, hoursReductionBps: i.hoursReductionBps,
      expectedHoursRule: i.expectedHoursRule, expectedHoursRuleVersion: i.expectedHoursRuleVersion, offerSecondsPerWeek: i.offerSecondsPerWeek,
      trailingSecondsPerWeek: i.trailingSecondsPerWeek, expectedSecondsPerWeek: r.expectedSecondsPerWeek, shortfallExpectedSeconds: r.shortfallExpectedSeconds.toString(),
      hourlyRateMinor: r.hourlyRateMinor.toString(), lockedRateUnit: i.lockedRateUnit, panelSize: i.panelSize ?? null,
    },
  };
}

export const calculateWindDownQuery = defineQuery(CalculateWindDown, {
  authorize: (actor) => isPaySystem(actor) || anyRole(actor, ['finance_preparer', 'finance_approver', 'delivery_lead']) || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    try {
      if (input.mode === 'notice') {
        const c = await calculateNotice(ctx, { placementId: input.placementId, noticeOn: input.noticeOn, endOn: input.endOn, hoursReductionBps: input.hoursReductionBps, asOf: input.asOf ?? ctx.now });
        if (!c.ok) return c;
        if (ctx.actor.kind === 'practitioner' && ctx.actor.practitionerId !== c.value.practitionerId) return fail({ code: 'PAY.FORBIDDEN', category: 'forbidden' });
        return ok(view(c.value.inputs, c.value.result, c.value.sha256));
      }
      const rule = await expectedHoursRule(ctx);
      const ruleVersion = rule.ok ? rule.value.version : 0;
      const i: WindDownInputs = input.mode === 'example'
        ? { mode: 'example', asOf: ctx.now, noticeDaysRequired: input.noticeDaysRequired, noticeDaysGiven: input.noticeDaysGiven, hoursReductionBps: null, expectedHoursRule: 'offer_hours', expectedHoursRuleVersion: ruleVersion, offerSecondsPerWeek: input.offerSecondsPerWeek, trailingSecondsPerWeek: 0, lockedRateMinor: BigInt(input.rateMinor), lockedRateUnit: input.rateUnit, unitEstimateMinSeconds: input.estimateMinSeconds, unitEstimateMaxSeconds: input.estimateMaxSeconds, currency: input.currency }
        : { mode: 'projection', asOf: ctx.now, noticeDaysRequired: input.shortfallDays, noticeDaysGiven: 0, hoursReductionBps: null, expectedHoursRule: 'offer_hours', expectedHoursRuleVersion: ruleVersion, offerSecondsPerWeek: input.expectedSecondsPerWeek, trailingSecondsPerWeek: 0, lockedRateMinor: BigInt(input.plannedRateMinor), lockedRateUnit: input.rateUnit, unitEstimateMinSeconds: input.estimateMinSeconds, unitEstimateMaxSeconds: input.estimateMaxSeconds, currency: input.currency, panelSize: input.panelSize };
      const r = calculateWindDown(i);
      return ok(view(i, r, await sha256Hex(canonicalJson(calculationInputs(i, r)))));
    } catch (e) {
      if (e instanceof WindDownError) return fail({ code: 'PAY.VALIDATION', category: 'validation', details: { reason: e.message } });
      throw e;
    }
  },
});
