/** OfferTerms v1 from 13's engagement terms and 17's worked wind-down example (14 §4.6 item 5, §4.7). */
import { ok, type Result } from '@pantheons/kernel';
import { applyOverrides, offerTermsSchema, type OfferTerms, type TermOverrides } from '../domain/offers';
import { callExternal, PayCalculateWindDown, type EngagementTerms } from '../infra/external';
import { STAFFING_ERRORS } from '../domain/errors';
import type { Ctx } from './_match-inputs';

export function baseTerms(t: EngagementTerms, windDownExampleMinor: string, windDownRuleVersion: string): OfferTerms {
  return offerTermsSchema.parse({
    engagement: { id: t.engagementId, title: t.title, sectorLabel: t.sectorLabel, clientName: t.clientName },
    rate: { ...t.rate, rateLock: true },
    hours: { expectedWeeklySeconds: t.expectedWeeklySeconds, maxWeeklySeconds: t.maxWeeklySeconds },
    dates: { startOn: t.startOn, plannedEndOn: t.plannedEndOn, timeZone: t.timeZone },
    ending: { noticeDays: t.noticeDays, windDownExampleMinor, windDownRuleVersion },
    work: { briefTypes: t.briefTypes, standardVersionId: t.standardVersionId, refereeReviewRateBps: t.refereeReviewRateBps },
    monitoring: { policy: t.monitoringPolicy, proctoringDisclosureRef: t.proctoringDisclosureRef },
    pay: { payoutSchedule: t.payoutSchedule, paidActivities: t.paidActivities, overrunCapBps: t.overrunCapBps },
    documents: t.documents,
    protected: t.protectedCategory ? { category: t.protectedCategory } : null,
    contacts: { engagementLeadStaffId: t.engagementLeadStaffId, supportRoute: t.supportRoute },
  });
}

/**
 * Terms with overrides and the worked example for the whole notice period, `mode = 'example'` (estimate, never
 * accrued, R-103). 17 unavailable ⇒ no offer (fail closed).
 */
export async function composeTerms(ctx: Ctx, t: EngagementTerms, overrides: TermOverrides, issuedOn: string): Promise<Result<OfferTerms>> {
  const draft = applyOverrides(baseTerms(t, '0', 'pending'), overrides);
  const example = await callExternal(
    ctx,
    PayCalculateWindDown,
    {
      mode: 'example',
      example: { rateAmountMinor: draft.rate.amountMinor, currency: draft.rate.currency, rateUnit: draft.rate.unit, rateCardId: draft.rate.rateCardId, rateMethodVersionId: draft.rate.rateMethodVersionId, expectedWeeklySeconds: draft.hours.expectedWeeklySeconds, noticeDays: draft.ending.noticeDays },
      issuedOn,
      endOn: issuedOn,
    },
    { code: STAFFING_ERRORS.windDownUnavailable.code, category: 'dependency' },
  );
  if (!example.ok) return example;
  return ok({ ...draft, ending: { ...draft.ending, windDownExampleMinor: example.value.amountMinor, windDownRuleVersion: example.value.ruleVersion } });
}
