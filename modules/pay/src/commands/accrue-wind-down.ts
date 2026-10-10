/**
 * pay.AccrueWindDown (17 §4.10, §5.1; C2; 35 R-060, R-102, R-104; on `staffing.placement.ending_notice_issued` /
 * `_amended`): recomputes at the notice's as-of with the same inputs, records the calculation and accrues an accepted
 * `wind_down` line at the notice amount, which is a floor: a higher recomputation adds a top-up line and an alert; a
 * lower one changes nothing. An amendment that raises the amount accrues the delta; a reduction or withdrawal
 * supersedes the unpaid line only with the practitioner's agreement DR (R-060). Billable class from 13's
 * `wind_down_billing` (`absorbed` until D-33). Idempotent per `(ending_notice, revision)`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { amendmentEffect, windDownAccrual } from '../domain/wind-down';
import { newId, q } from '../infra/db';
import { linesBySource } from '../infra/lines';
import { LabsGetEngagementTerms } from '../infra/upstream';
import { accrueSimple } from './_accrual';
import { guarded } from './_shared';
import { supersedeLine } from './_supersede';
import { calculateNotice } from './_wind-down';

const uuid = z.uuid();

export const AccrueWindDown = defineCommand({
  name: 'pay.AccrueWindDown',
  input: z.object({
    endingNoticeId: uuid,
    placementId: uuid,
    kind: z.enum(['issued', 'amended', 'withdrawn']).default('issued'),
    noticeOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    hoursReductionBps: z.number().int().min(1).max(10000).nullable().default(null),
    promisedAmountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/).nullable().default(null),
    calculationSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().default(null),
    asOf: z.string(),
    noticeDecisionRecordId: uuid,
    practitionerAgreementDrId: uuid.nullable().default(null),
    causeEventId: uuid.nullable().default(null),
  }),
  output: z.object({ calculationId: uuid.nullable(), lineIds: z.array(uuid), mismatch: z.boolean() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded<{ calculationId: string | null; lineIds: string[]; mismatch: boolean }>(async () => {
      const prior = await q(ctx.tx)<{ id: string; revision: number; amount_minor: string; promised_amount_minor: string | null; calculation_sha256: string }[]>`
        select id, revision, amount_minor::text, promised_amount_minor::text, calculation_sha256 from pay.wind_down_calculations
         where ending_notice_id = ${input.endingNoticeId} order by revision desc`;
      if (input.kind === 'issued' && prior.length > 0) return ok({ calculationId: prior[0]?.id ?? null, lineIds: [], mismatch: false });

      const calc = await calculateNotice(ctx, { placementId: input.placementId, noticeOn: input.noticeOn, endOn: input.endOn, hoursReductionBps: input.hoursReductionBps, asOf: input.asOf });
      if (!calc.ok) return calc;
      const c = calc.value;
      const billing = await ctx.query(LabsGetEngagementTerms, ctx.tx, { engagementId: c.engagementId });
      // 13 types `windDownBilling` as a string; only the two settled values are honoured (D-33 is open).
      const billed = billing.ok ? billing.value.windDownBilling : null;
      const billableClass: 'absorbed' | 'billed_at_cost' = billed === 'billed_at_cost' ? 'billed_at_cost' : 'absorbed';
      const projectId = billing.ok ? billing.value.projectId : null;
      const recomputed = c.result.amountMinor;
      const promised = input.promisedAmountMinor === null ? null : BigInt(input.promisedAmountMinor);
      const revision = prior.length;
      const existingLines = (await linesBySource(ctx.tx, 'ending_notice', input.endingNoticeId)).filter((l) => l.lineType === 'wind_down' && l.status !== 'superseded');
      const previousTotal = existingLines.reduce((s, l) => s + l.amountMinor, 0n);
      return ctx.asWriter('pay', async (w) => {
        const calcId = newId(ctx.now);
        let mismatch = input.calculationSha256 !== null && input.calculationSha256 !== c.sha256;
        const lineIds: string[] = [];
        const accrue = async (amount: bigint, sourceId: string, code: string) => {
          if (amount <= 0n) return ok(undefined);
          const r = await accrueSimple(ctx, w, {
            practitionerId: c.practitionerId, lineType: 'wind_down', sourceType: 'ending_notice', sourceId, amountMinor: amount, currency: c.currency,
            rateSource: 'formula', rateMinor: c.result.hourlyRateMinor, rateUnit: 'hour', billableClass, explanationCode: code,
            decisionRecordId: input.noticeDecisionRecordId, placementId: input.placementId, engagementId: c.engagementId, projectId,
            labOrgId: c.labOrgId, fieldId: c.fieldId, workDateOn: input.endOn,
          }, 'accepted', input.causeEventId);
          if (!r.ok) return r;
          lineIds.push(r.value.id);
          return ok(undefined);
        };
        let accruedLineId: string | null = null;
        if (input.kind === 'issued') {
          const plan = windDownAccrual(promised, recomputed);
          mismatch = mismatch || plan.mismatch;
          const a = await accrue(plan.baseMinor, input.endingNoticeId, 'wind_down_notice');
          if (!a.ok) return a;
          accruedLineId = lineIds[0] ?? null;
          const b = await accrue(plan.topUpMinor, calcId, 'wind_down_top_up');
          if (!b.ok) return b;
        } else {
          const target = input.kind === 'withdrawn' ? 0n : (promised ?? recomputed) > recomputed ? (promised ?? recomputed) : recomputed;
          const effect = amendmentEffect(previousTotal, target, input.practitionerAgreementDrId !== null);
          if (effect.kind === 'delta') {
            const a = await accrue(effect.deltaMinor, calcId, 'wind_down_amendment');
            if (!a.ok) return a;
            accruedLineId = lineIds[0] ?? null;
          } else if (effect.kind === 'supersede') {
            const main = existingLines.find((l) => l.sourceId === input.endingNoticeId) ?? existingLines[0];
            if (main && (main.status === 'accepted' || main.status === 'carried_forward' || main.status === 'released')) {
              const others = previousTotal - main.amountMinor;
              const newMain = effect.newMinor > others ? effect.newMinor - others : 0n;
              const s = await supersedeLine(ctx, w, main, { newAmountMinor: newMain, practitionerOwnCorrection: true, fraudFindingId: null, decisionRecordId: input.practitionerAgreementDrId, causeKey: `notice:${input.endingNoticeId}:${revision}`, explanationCode: 'notice_change' });
              if (!s.ok) return s;
              accruedLineId = s.value.replacementLineId;
            }
          }
        }
        await q(w)`
          insert into pay.wind_down_calculations (id, ending_notice_id, placement_id, practitioner_id, revision, as_of_at, notice_days_required,
            notice_days_given, shortfall_days, hours_reduction_bps, expected_hours_rule, expected_hours_rule_version, offer_seconds_per_week,
            trailing_seconds_per_week, expected_seconds_per_week, shortfall_expected_seconds, locked_rate_minor, currency, amount_minor,
            formula_version, calculation_sha256, promised_amount_minor, mismatch, practitioner_agreement_dr_id, accrued_line_id, billable_class)
          values (${calcId}, ${input.endingNoticeId}, ${input.placementId}, ${c.practitionerId}, ${revision}, ${input.asOf}, ${c.inputs.noticeDaysRequired},
            ${c.inputs.noticeDaysGiven}, ${c.result.shortfallDays}, ${input.hoursReductionBps}, ${c.inputs.expectedHoursRule}, ${c.inputs.expectedHoursRuleVersion},
            ${c.inputs.offerSecondsPerWeek}, ${c.inputs.trailingSecondsPerWeek}, ${c.result.expectedSecondsPerWeek}, ${c.result.shortfallExpectedSeconds.toString()},
            ${c.result.hourlyRateMinor.toString()}, ${c.currency}, ${recomputed.toString()}, 'wd_v1', ${c.sha256}, ${promised === null ? null : promised.toString()},
            ${mismatch}, ${input.practitionerAgreementDrId}, ${accruedLineId}, ${billableClass})`;
        if (mismatch) await ctx.recordAudit({ action: 'create', objectType: 'wind_down_calculation', objectId: calcId, subjectPractitionerId: c.practitionerId, details: { alert: 'wind_down_mismatch' } });
        return ok({ calculationId: calcId, lineIds, mismatch });
      });
    }),
});
