/**
 * staffing.ListBoardForPractitioner (14 §4.5.8, §4.5.9; E-16). Open listings (13) with the live explanation from
 * the same evaluator the runs use, for the signed-in practitioner only: board class, reasons, steps already done,
 * "pays less" against their current engagement in the field (C3), and listings below their private minimum hidden
 * by default with a count (only they see why). Order: class, preferred met, steps remaining, newest.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { ListBoardForPractitioner } from '@pantheons/contracts/staffing';
import { isPractitioner } from '../domain/authz';
import { boardClass, evaluateGates, isBelowPrivateMinimum, reusableSteps, tierValues, type Policy } from '../domain/matching';
import { matchInput } from '../domain/snapshots';
import { asRateUnit, callExternal, fxPpm, LabsListEngagementListings, VettingCheckEligibility } from '../infra/external';
import { ownFeatures } from '../infra/features-repo';
import { placementHistory } from '../infra/offers-repo';
import { publishedPolicy } from '../infra/policy-repo';
import { engagementOf, loadPolicy, loadTerms } from '../commands/_match-inputs';

export const listBoardForPractitioner = defineQuery(ListBoardForPractitioner, {
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const listings = await callExternal(ctx, LabsListEngagementListings, {});
    const policyRow = await publishedPolicy(ctx.tx);
    if (!listings.ok) return ok({ status: 'listings_unavailable' as const, items: [], hiddenBelowMinimum: 0, policyVersionNo: policyRow?.versionNo ?? null });
    const f = await ownFeatures(ctx.tx);
    if (!f || !policyRow) return ok({ status: 'no_features' as const, items: [], hiddenBelowMinimum: 0, policyVersionNo: policyRow?.versionNo ?? null });
    // The board explains with exactly the policy runs use; without its parameters there is no explanation (fail closed).
    const loaded = await loadPolicy(ctx);
    if (!loaded.ok) return ok({ status: 'no_features' as const, items: [], hiddenBelowMinimum: 0, policyVersionNo: policyRow.versionNo });
    const policy: Policy = loaded.value;
    const parameters = policy.parameters;
    const countryEligible: Record<string, boolean> = {};
    if (f.countryCode) {
      const e = await callExternal(ctx, VettingCheckEligibility, { countryCode: f.countryCode });
      countryEligible[f.countryCode] = e.ok && e.value.eligibility === 'eligible';
    }
    const history = await placementHistory(ctx.tx, f.practitionerId);
    const items = [];
    let hidden = 0;
    for (const l of listings.value.listings) {
      const unit = asRateUnit(l.rateUnit);
      if (unit === null) continue;
      const terms = await loadTerms(ctx, l.engagementId);
      if (!terms.ok) continue;
      const e = await engagementOf(ctx, terms.value);
      const fx: Record<string, number> = {};
      if (f.privateMinimum && f.privateMinimum.currency !== e.rate.currency) {
        const ppm = await fxPpm(ctx, f.privateMinimum.currency, e.rate.currency);
        if (ppm !== null) fx[f.privateMinimum.currency] = ppm;
      }
      const runCtx = { runId: `board:${f.practitionerId}`, now: ctx.now, countryEligible, fxPpm: fx };
      const p = matchInput(f, e.fieldId, undefined, []);
      const spec = { panelSpecId: null, placesNeeded: terms.value.places, rows: [], compositionTargets: [] };
      const gates = evaluateGates(e, spec, p, policy, runCtx).filter((g) => g.gate !== 'G8');
      const steps = reusableSteps(e, p);
      const below = isBelowPrivateMinimum(e, p, parameters, runCtx);
      if (below && !input.showBelowMinimum) {
        hidden += 1;
        continue;
      }
      const cls = boardClass(gates, steps);
      if (input.openToMe && cls >= 2) continue;
      const tiers = tierValues(e, spec, p, policy, runCtx);
      const current = history.filter((h) => h.fieldId === e.fieldId && h.rateUnit === e.rate.unit && h.currency === e.rate.currency && h.endedOn === null).sort((a, b) => (a.lockedAt < b.lockedAt ? 1 : -1))[0];
      items.push({
        engagementId: l.engagementId, slug: l.slug, title: l.title, sectorLabel: l.sectorLabel,
        // 13 carries the rate flat on the card and `publishedAt` for when it went up; a listing with no publish
        // instant sorts last rather than being dropped from the board.
        rate: { amountMinor: l.rateMinor, currency: l.currency, unit }, postedAt: l.publishedAt ?? '', eligibilityClass: cls,
        reasons: gates.flatMap((g) => g.reasons).filter((r) => r.audience !== 'staff'), stepsDone: steps.done, stepsTotal: steps.total,
        paysLess: current !== undefined && BigInt(e.rate.amountMinor) < BigInt(current.lockedRateMinor), hiddenBelowMinimum: below, _met: tiers.t2Met,
      });
    }
    items.sort((a, b) => a.eligibilityClass - b.eligibilityClass || b._met - a._met || (a.stepsTotal - a.stepsDone) - (b.stepsTotal - b.stepsDone) || (a.postedAt < b.postedAt ? 1 : -1));
    return ok({ status: 'ok' as const, items: items.map(({ _met, ...rest }) => rest), hiddenBelowMinimum: hidden, policyVersionNo: policyRow.versionNo });
  },
});
