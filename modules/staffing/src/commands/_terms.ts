/** OfferTerms v1 from 13's engagement terms and 17's worked wind-down example (14 §4.6 item 5, §4.7). */
import { ok, type Result } from '@pantheons/kernel';
import { applyOverrides, offerTermsSchema, type OfferTerms, type TermOverrides } from '../domain/offers';
import { windDownExample, type EngagementTerms } from '../infra/external';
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
export async function composeTerms(ctx: Ctx, t: EngagementTerms, overrides: TermOverrides): Promise<Result<OfferTerms>> {
  const draft = applyOverrides(baseTerms(t, '0', 'pending'), overrides);
  const example = await windDownExample(ctx, {
    noticeDays: draft.ending.noticeDays,
    offerSecondsPerWeek: draft.hours.expectedWeeklySeconds,
    rateMinor: draft.rate.amountMinor,
    rateUnit: draft.rate.unit,
    currency: draft.rate.currency,
  });
  if (!example.ok) return example;
  return ok({ ...draft, ending: { ...draft.ending, windDownExampleMinor: example.value.amountMinor, windDownRuleVersion: example.value.ruleVersion } });
}
