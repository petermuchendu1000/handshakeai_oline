/**
 * StartPlacement's work (14 §3.10, §4.7, §4.8), shared by the StartPlacement command and the last practitioner
 * signature: the rate locks from the accepted revision (C3), onboarding steps are created with reuse, DR
 * `PLACEMENT/start`, the place moves from the offer to the placement, `staffing.placement.started`. If the engagement
 * closed between acceptance and the last signature, the offer is withdrawn (`engagement_closed`) instead.
 */
import { fail, formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { StaffingOfferWithdrawn, StaffingPlacementStarted } from '@pantheons/contracts/staffing';
import { STAFFING_ERRORS } from '../domain/errors';
import { offerTermsSchema } from '../domain/offers';
import { planOnboarding, type StepKind } from '../domain/placements';
import { callExternal, LabsGetOnboardingEstimates, nextPayCutoffAt, PayGetPayeeReadiness } from '../infra/external';
import { findFeatures } from '../infra/features-repo';
import { currentRevision, findOffer, markClosed, releasePlace, signaturesOf } from '../infra/offers-repo';
import { insertPlacement, insertSteps, placementOfOffer } from '../infra/placements-repo';
import { loadTerms } from './_match-inputs';
import { decide } from './_shared';

export type StartOutcome = { placementId: string | null; withdrawn: boolean };

export async function startPlacement(ctx: CommandContext, offerId: string): Promise<Result<StartOutcome>> {
  const offer = await ctx.asWriter('staffing', (w) => findOffer(w, offerId));
  if (!offer) return fail(STAFFING_ERRORS.notFound);
  const existing = await ctx.asWriter('staffing', (w) => placementOfOffer(w, offerId));
  if (existing) return ok({ placementId: existing.id, withdrawn: false });
  if (offer.status !== 'accepted' || offer.acceptedRevisionNo === null) return fail(STAFFING_ERRORS.offerClosed);
  const rev = await ctx.asWriter('staffing', (w) => currentRevision(w, offer));
  const terms = offerTermsSchema.safeParse(rev?.terms);
  if (!rev || !terms.success) return fail(STAFFING_ERRORS.validation);
  const signed = await ctx.asWriter('staffing', (w) => signaturesOf(w, offerId));
  const missing = terms.data.documents.filter((d) => !signed.some((s) => s.signerKind === 'practitioner' && s.documentKind === d.kind && s.documentSha256 === d.sha256 && s.offerTermsSha256 === rev.termsSha256));
  if (missing.length > 0) return fail({ ...STAFFING_ERRORS.documentChanged, details: { unsigned: missing.map((d) => d.kind).join(',') } });

  const engagement = await loadTerms(ctx, offer.engagementId);
  if (!engagement.ok) return engagement;
  if (engagement.value.status !== 'open') {
    // §4.7 failure path: withdrawn, the practitioner told (22); a start inside the notice window is handled on A-10.
    return ctx.asWriter('staffing', async (w) => {
      await markClosed(w, offer.id, 'withdrawn', 'engagement_closed');
      const e = await ctx.emit(StaffingOfferWithdrawn, { offer_id: formatTypedId('ofr', offer.id), reason_code: 'engagement_closed' }, { aggregateId: offer.id, tenantId: offer.labOrgId, subjectPractitionerId: offer.practitionerId });
      return e.ok ? ok({ placementId: null, withdrawn: true }) : e;
    });
  }
  const t = engagement.value;
  const features = await ctx.asWriter('staffing', (w) => findFeatures(w, offer.practitionerId));
  const payee = await callExternal(ctx, PayGetPayeeReadiness, { practitionerId: offer.practitionerId });
  const estimates = await callExternal(ctx, LabsGetOnboardingEstimates, { engagementId: offer.engagementId });
  const payCutoffAt = payee.ok && !payee.value.ready ? await nextPayCutoffAt(ctx) : null;
  const asOf = features?.refreshedAt.slice(0, 10) ?? null;
  const steps = planOnboarding({
    signedAt: ctx.now,
    identityVerifiedOn: features?.identityVerifiedOn ?? null,
    requiresIdentityVerification: t.requiresIdentityVerification,
    requiresClientChecks: t.requiresClientChecks,
    restrictedTier: t.securityTier === 'restricted',
    mfaEnrolledOn: features?.mfaEnrolled ? asOf : null,
    standardVersionId: terms.data.work.standardVersionId,
    // Reuse is dated by the projection's as-of (the event that recorded it), never a guessed day.
    trainedOn: features?.trainedStandardIds.includes(terms.data.work.standardVersionId) ? asOf : null,
    requiresCalibration: t.requiresCalibration,
    calibratedOn: features?.calibratedStandardIds.includes(terms.data.work.standardVersionId) ? asOf : null,
    // 17 answers whether the payee is ready, not the day it became ready, so a ready payee is dated the day the
    // check ran — an observation, like the as-of dates above, not a guessed day.
    payoutReadyOn: payee.ok && payee.value.ready ? ctx.now.slice(0, 10) : null,
  });
  const dr = await decide(ctx, {
    action: 'PLACEMENT/start', reasoning: 'All engagement documents are signed; the accepted terms are locked (Rate Lock).',
    subject: { type: 'offer', id: offer.id }, subjectPractitionerId: offer.practitionerId, labOrgId: offer.labOrgId, commitments: ['C3', 'C19'],
    facts: { locked_rate_minor: terms.data.rate.amountMinor, currency: terms.data.rate.currency, rate_unit: terms.data.rate.unit, notice_days: terms.data.ending.noticeDays, terms_sha256: rev.termsSha256 },
  });
  if (!dr.ok) return dr;
  return ctx.asWriter('staffing', async (w) => {
    const placementId = await insertPlacement(w, {
      labOrgId: offer.labOrgId, offerId: offer.id, acceptedRevisionId: rev.id, practitionerId: offer.practitionerId, engagementId: offer.engagementId, projectId: offer.projectId,
      fieldId: t.fieldId, lockedRateMinor: terms.data.rate.amountMinor, rateUnit: terms.data.rate.unit, currency: terms.data.rate.currency, rateCardId: terms.data.rate.rateCardId,
      rateMethodVersionId: terms.data.rate.rateMethodVersionId, expectedWeeklySeconds: terms.data.hours.expectedWeeklySeconds, maxWeeklySeconds: terms.data.hours.maxWeeklySeconds,
      noticeDays: terms.data.ending.noticeDays, timeZone: terms.data.dates.timeZone, startOn: terms.data.dates.startOn, plannedEndOn: terms.data.dates.plannedEndOn,
      protected: terms.data.protected !== null, lockedAt: ctx.now, lockDecisionRecordId: dr.value,
    });
    const est: Partial<Record<StepKind, { min: number; max: number }>> = {};
    if (estimates.ok) for (const s of estimates.value.steps) est[s.kind] = { min: s.minSeconds, max: s.maxSeconds };
    await insertSteps(w, offer.labOrgId, placementId, steps, est, payCutoffAt);
    await releasePlace(w, offer.id);
    await ctx.recordAudit({ action: 'create', objectType: 'placement', objectId: placementId, labOrgId: offer.labOrgId, subjectPractitionerId: offer.practitionerId, decisionRecordId: dr.value });
    const e = await ctx.emit(
      StaffingPlacementStarted,
      {
        placement_id: formatTypedId('plc', placementId), engagement_id: formatTypedId('eng', offer.engagementId), practitioner_id: formatTypedId('prc', offer.practitionerId),
        locked_rate: { amount_minor: terms.data.rate.amountMinor, currency: terms.data.rate.currency }, rate_unit: terms.data.rate.unit, notice_days: terms.data.ending.noticeDays,
        start_on: terms.data.dates.startOn, decision_record_id: dr.value,
      },
      { aggregateId: placementId, tenantId: offer.labOrgId, subjectPractitionerId: offer.practitionerId, decisionRecordId: dr.value },
    );
    return e.ok ? ok({ placementId, withdrawn: false }) : e;
  });
}
