/**
 * staffing.SendOffers (14 §3.9, §4.6; A-08). All or nothing per call; a precondition failure returns the checklist
 * item and sends nothing. Guards: OfferTerms valid, sector label (C13), monitoring equals the listing (C9), rate not
 * below 17's rate card (C17), notice not below `C2.notice_days_min` (C2), places (I-7, under a lock on the
 * engagement's offers), eligible candidate or manual reason (F7), a skip reason for every higher-ranked candidate
 * passed over (F7, F9), an override reason below a private minimum. Each offer reserves its place, carries
 * "pays less" from its revision (C3) and expires after `staffing.offer_expiry_days`.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingOfferSent } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { belowPrivateMinimum } from '../domain/matching';
import { checkTermsForSend, missingSkipReasons, offerTermsSchema, placesAvailable, SKIP_REASON_CODES, type OfferTerms } from '../domain/offers';
import { readNumbers, sha256Text } from '../infra/db';
import { callExternal, PayGetRateCard, PayGetReferenceFxRate } from '../infra/external';
import { findFeatures } from '../infra/features-repo';
import { candidatesOf, engagementLoad, findCandidate, markCandidate } from '../infra/matching-repo';
import { currentRevision, findOffer, markSent, offersOfEngagement, touchFeaturesOffered, type OfferRow, type RevisionRow } from '../infra/offers-repo';
import { staffCan } from '../infra/scope';
import { loadPolicy, loadTerms } from './_match-inputs';

const REFUSAL = {
  sector_label_required: STAFFING_ERRORS.sectorLabelRequired,
  monitoring_not_on_listing: STAFFING_ERRORS.monitoringNotOnListing,
  rate_below_rate_card: STAFFING_ERRORS.rateBelowRateCard,
  notice_below_minimum: STAFFING_ERRORS.noticeBelowMinimum,
} as const;

export const SendOffers = defineCommand({
  name: 'staffing.SendOffers',
  input: z.object({
    engagementId: z.uuid(),
    offerIds: z.array(z.uuid()).min(1).max(200),
    skipReasons: z.array(z.object({ matchCandidateId: z.uuid(), reasonCode: z.enum(SKIP_REASON_CODES), note: z.string().trim().min(1).max(1000).nullable().default(null) })).default([]),
    belowMinimumOverrides: z.array(z.object({ offerId: z.uuid(), reason: z.string().trim().min(20).max(1000) })).default([]),
  }),
  output: z.object({ sent: z.array(z.object({ offerId: z.uuid(), ref: z.string(), expiresAt: z.string() })) }),
  consequential: false,
  commitments: ['C2', 'C3', 'C9', 'C13', 'C17'],
  errors: [
    STAFFING_ERRORS.placesExceeded.code, STAFFING_ERRORS.sectorLabelRequired.code, STAFFING_ERRORS.rateBelowRateCard.code, STAFFING_ERRORS.noticeBelowMinimum.code,
    STAFFING_ERRORS.monitoringNotOnListing.code, STAFFING_ERRORS.skipReasonRequired.code, STAFFING_ERRORS.belowMinimumReasonRequired.code,
  ],
  authorize: staff('delivery_lead', 'supply_ops'),
  handler: async (ctx, input) => {
    const terms = await loadTerms(ctx, input.engagementId);
    if (!terms.ok) return terms;
    const t = terms.value;
    if (!(await staffCan(ctx.tx, 'offers:write', t.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (t.status !== 'open') return fail(STAFFING_ERRORS.engagementNotOpen);
    const card = await callExternal(ctx, PayGetRateCard, { rateCardId: t.rate.rateCardId, at: ctx.now }, { code: STAFFING_ERRORS.rateBelowRateCard.code, category: 'precondition' });
    if (!card.ok) return card;
    const params = await readNumbers(ctx, ['C2.notice_days_min', 'staffing.offer_expiry_days']);
    if (!params.ok) return params;
    const policy = await loadPolicy(ctx);
    if (!policy.ok) return policy;

    const offers: { o: OfferRow; rev: RevisionRow; terms: OfferTerms; below: boolean; override: { offerId: string; reason: string } | undefined }[] = [];
    for (const id of input.offerIds) {
      const o = await findOffer(ctx.tx, id);
      if (!o || o.engagementId !== t.engagementId || o.status !== 'draft') return fail({ ...STAFFING_ERRORS.offerClosed, details: { offerId: id } });
      const rev = await currentRevision(ctx.tx, o);
      const parsed = offerTermsSchema.safeParse(rev?.terms);
      if (!rev || !parsed.success) return fail({ ...STAFFING_ERRORS.validation, details: { offerId: id, reason: 'terms_schema' } });
      const refusal = checkTermsForSend(parsed.data, { monitoringPolicy: t.monitoringPolicy, proctoringDisclosureRef: t.proctoringDisclosureRef, rateCard: card.value }, params.value['C2.notice_days_min']);
      if (refusal) return fail({ ...REFUSAL[refusal], details: { offerId: id } });
      if (o.matchCandidateId !== null) {
        const c = await findCandidate(ctx.tx, o.matchCandidateId);
        if (!c || c.eligibility !== 'eligible') return fail({ ...STAFFING_ERRORS.noLongerEligible, details: { offerId: id } });
      } else if (o.manualReasonCode === null) {
        return fail({ ...STAFFING_ERRORS.skipReasonRequired, details: { offerId: id } });
      }
      // G8 against the current private minimum: below it needs a stated override reason (E-17 "shouldn't happen").
      const f = await findFeatures(ctx.tx, o.practitionerId);
      let below = false;
      if (f?.privateMinimum) {
        const fx: Record<string, number> = {};
        if (f.privateMinimum.currency !== parsed.data.rate.currency) {
          const r = await callExternal(ctx, PayGetReferenceFxRate, { from: f.privateMinimum.currency, to: parsed.data.rate.currency });
          if (r.ok) fx[f.privateMinimum.currency] = r.value.ratePpm;
        }
        below = belowPrivateMinimum(parsed.data.rate, t.hourlyEquivalentMinor, f.privateMinimum, policy.value.parameters.fxToleranceBps, fx);
      }
      const override = input.belowMinimumOverrides.find((x) => x.offerId === id);
      if (below && !override) return fail({ ...STAFFING_ERRORS.belowMinimumReasonRequired, details: { offerId: id } });
      offers.push({ o, rev, terms: parsed.data, below, override });
    }

    // F7: passing over a higher-ranked proposed candidate needs a MATCH-SKIP reason.
    const runIds = [...new Set(offers.map((x) => x.o.matchCandidateId).filter((c): c is string => c !== null))];
    const skipMap = new Map(input.skipReasons.map((s) => [s.matchCandidateId, s.reasonCode]));
    const candidateRun = runIds.length > 0 ? (await findCandidate(ctx.tx, runIds[0] as string))?.matchRunId : undefined;
    const runCandidates = candidateRun ? await candidatesOf(ctx.tx, candidateRun) : [];
    const missing = missingSkipReasons(runCandidates.map((c) => ({ matchCandidateId: c.id, rankPosition: c.rankPosition, status: c.status })), new Set(runIds), skipMap);
    if (missing.length > 0) return fail({ ...STAFFING_ERRORS.skipReasonRequired, details: { matchCandidateIds: missing.join(',') } });

    return ctx.asWriter('staffing', async (w) => {
      // I-7: the engagement's offer rows are locked while places are counted.
      await offersOfEngagement(w, t.engagementId, true);
      const load = await engagementLoad(w, t.engagementId);
      if (!placesAvailable(t.places, load.live + load.reserved, offers.length)) return fail({ ...STAFFING_ERRORS.placesExceeded, details: { places: t.places, taken: load.live + load.reserved } });
      const expiresAt = new Date(Date.parse(ctx.now) + params.value['staffing.offer_expiry_days'] * 86_400_000).toISOString();
      const sent = [];
      for (const x of offers) {
        const reasonSha = x.override ? await sha256Text(w, x.override.reason) : null;
        if (!(await markSent(w, x.o.id, ctx.actor.userId as string, ctx.now, expiresAt, x.below, reasonSha))) return fail(STAFFING_ERRORS.offerClosed);
        if (x.o.matchCandidateId) await markCandidate(w, x.o.matchCandidateId, 'offered', { offerId: x.o.id, decidedBy: ctx.actor.userId, at: ctx.now });
        await touchFeaturesOffered(w, x.o.practitionerId, ctx.now, x.terms.hours.expectedWeeklySeconds);
        await ctx.recordAudit({ action: 'edit', objectType: 'offer', objectId: x.o.id, objectRef: x.o.ref, labOrgId: t.labOrgId, subjectPractitionerId: x.o.practitionerId, details: { status: 'sent', pays_less: x.rev.paysLess, below_private_minimum: x.below } });
        const e = await ctx.emit(
          StaffingOfferSent,
          { offer_id: formatTypedId('ofr', x.o.id), engagement_id: formatTypedId('eng', t.engagementId), practitioner_id: formatTypedId('prc', x.o.practitionerId), revision_no: x.rev.revisionNo, expires_at: expiresAt, pays_less: x.rev.paysLess },
          { aggregateId: x.o.id, tenantId: t.labOrgId, subjectPractitionerId: x.o.practitionerId },
        );
        if (!e.ok) return e;
        sent.push({ offerId: x.o.id, ref: x.o.ref, expiresAt });
      }
      for (const s of input.skipReasons) {
        const c = runCandidates.find((rc) => rc.id === s.matchCandidateId);
        if (!c || c.status !== 'proposed') continue;
        await markCandidate(w, c.id, 'skipped', { skipReasonCode: s.reasonCode, skipNoteSha256: s.note ? await sha256Text(w, s.note) : null, decidedBy: ctx.actor.userId, at: ctx.now });
        await ctx.recordAudit({ action: 'edit', objectType: 'match_candidate', objectId: c.id, labOrgId: t.labOrgId, details: { status: 'skipped', reason_code: s.reasonCode } });
      }
      return ok({ sent });
    });
  },
});
