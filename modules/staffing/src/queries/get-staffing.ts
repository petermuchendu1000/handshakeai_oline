/**
 * staffing.GetStaffing (14 §4.5.8, §5.2; A-08): per engagement of the project the places, the latest run with ranked
 * candidates (pseudonyms, reason words, factor facts, "below their private minimum: yes", never the amount or a
 * score), gate failure counts, offers and the accepted roster with lock DRs. Staff scoped to the client (RLS).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetStaffing } from '@pantheons/contracts/staffing';
import { staff } from '../domain/authz';
import { callExternal, LabsGetProject } from '../infra/external';
import { candidatesOf, latestRun, runsOfProject } from '../infra/matching-repo';
import { offersOfProject, currentRevision } from '../infra/offers-repo';
import { publishedPolicy } from '../infra/policy-repo';
import { placementsWhere } from '../infra/placements-repo';
import { loadTerms } from '../commands/_match-inputs';
import { pseudonymsFor } from './_shared';

export const getStaffing = defineQuery(GetStaffing, {
  authorize: staff('delivery_lead', 'supply_ops', 'data_owner'),
  handler: async (ctx, input) => {
    const project = await callExternal(ctx, LabsGetProject, { projectId: input.projectId });
    const offers = await offersOfProject(ctx.tx, input.projectId);
    const placements = await placementsWhere(ctx.tx, { projectId: input.projectId });
    const runs = await runsOfProject(ctx.tx, input.projectId);
    const engagementIds = [...new Set([...(project.ok ? project.value.engagements.map((e) => e.engagementId) : []), ...offers.map((o) => o.engagementId), ...placements.map((p) => p.engagementId), ...runs.map((r) => r.engagementId)])];
    const labOrgId = project.ok ? project.value.project.labOrgId : (offers[0]?.labOrgId ?? placements[0]?.labOrgId ?? runs[0]?.labOrgId ?? null);
    const engagements = [];
    let termsAvailable = project.ok;
    for (const engagementId of engagementIds) {
      const terms = await loadTerms(ctx, engagementId);
      if (!terms.ok) termsAvailable = false;
      const run = (await latestRun(ctx.tx, engagementId, ['completed', 'failed'])) ?? null;
      const cands = run && run.status === 'completed' ? await candidatesOf(ctx.tx, run.id) : [];
      const eOffers = offers.filter((o) => o.engagementId === engagementId);
      const ePlacements = placements.filter((p) => p.engagementId === engagementId);
      const names = labOrgId ? await pseudonymsFor(ctx, labOrgId, [...cands.map((c) => c.practitionerId), ...eOffers.map((o) => o.practitionerId), ...ePlacements.map((p) => p.practitionerId)]) : new Map<string, string>();
      const offerRows = [];
      for (const o of eOffers) {
        const rev = await currentRevision(ctx.tx, o);
        offerRows.push({ offerId: o.id, ref: o.ref, status: o.status, revisionNo: o.currentRevisionNo, sentAt: o.sentAt, expiresAt: o.expiresAt, paysLess: rev?.paysLess ?? false, manual: o.matchCandidateId === null, pseudonym: names.get(o.practitionerId) ?? null });
      }
      engagements.push({
        engagementId, title: terms.ok ? terms.value.title : null, places: terms.ok ? terms.value.places : null,
        placesFilled: ePlacements.filter((p) => p.status !== 'ended').length, openOffers: eOffers.filter((o) => o.status === 'sent' || o.status === 'accepted').length,
        run: run ? { matchRunId: run.id, status: run.status, policyVersionId: run.policyVersionId, startedAt: run.startedAt, completedAt: run.completedAt, placesOpen: run.placesOpen, evaluatedN: run.evaluatedN, eligibleN: run.eligibleN, gateFailureCounts: run.gateFailureCounts, errorCode: run.errorCode, inputSha256: run.inputSha256 } : null,
        candidates: cands.map((c) => ({
          matchCandidateId: c.id, pseudonym: names.get(c.practitionerId) ?? null, eligibility: c.eligibility, rankPosition: c.rankPosition, status: c.status,
          reasons: c.reasons.filter((r) => r.audience !== 'practitioner'), unmetGates: c.gateResults.filter((g) => !g.passed).map((g) => g.gate), t2Band: c.t2Band, preferredMet: c.t2Met,
          preferredTotal: c.t2Total, idle: c.t3Idle, daysWaiting: c.t3DaysWaiting, stepsDone: c.t4Done, stepsTotal: c.t4Total, capacityFit: c.t5Fit,
          belowPrivateMinimum: c.gateResults.some((g) => g.gate === 'G8' && !g.passed), promoted: c.compositionPromoted ? `composition_target:${c.compositionCategory ?? ''}` : c.reasons.some((r) => r.code === 'idle_floor') ? 'idle_floor' : null, offerId: c.offerId,
        })),
        offers: offerRows,
        placements: ePlacements.map((p) => ({ placementId: p.id, status: p.status, lockedRate: { amountMinor: p.lockedRateMinor, currency: p.currency }, rateUnit: p.rateUnit as 'hour', startOn: p.startOn, lockedAt: p.lockedAt, lockDecisionRecordId: p.lockDecisionRecordId, pseudonym: names.get(p.practitionerId) ?? null })),
      });
    }
    const pol = await publishedPolicy(ctx.tx);
    return ok({ projectId: input.projectId, labOrgId, termsAvailable, engagements, policy: pol ? { policyVersionId: pol.id, versionNo: pol.versionNo, status: pol.status, gates: pol.gates, tiers: pol.tiers, parameters: pol.parameters } : null });
  },
});
