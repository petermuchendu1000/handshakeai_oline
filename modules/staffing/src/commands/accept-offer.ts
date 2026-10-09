/**
 * staffing.AcceptOffer (14 §3.9, §4.7; E-17). The practitioner accepts the revision they read (a stale number is a
 * conflict, and E-17 shows the diff); hard gates G3, G5, G7 and G11 are re-checked against the current facts; the
 * M-11 monitoring policy version they acknowledged is recorded (35 R-161). The signing deadline is unchanged.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingOfferAccepted } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { freeSeconds } from '../domain/matching';
import { offerTermsSchema } from '../domain/offers';
import { sql } from '../infra/db';
import { findFeatures } from '../infra/features-repo';
import { currentRevision, findOffer, markAccepted } from '../infra/offers-repo';

export const AcceptOffer = defineCommand({
  name: 'staffing.AcceptOffer',
  input: z.object({ offerId: z.uuid(), revisionNo: z.number().int().min(1), monitoringPolicyVersionRef: z.string().min(1).max(100) }),
  output: z.object({ offerId: z.uuid(), revisionNo: z.number().int(), signBy: z.string() }),
  consequential: false,
  errors: [STAFFING_ERRORS.staleRevision.code, STAFFING_ERRORS.offerClosed.code, STAFFING_ERRORS.noLongerEligible.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const offer = await findOffer(ctx.tx, input.offerId);
    if (!offer || offer.practitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
    if (offer.status !== 'sent' || offer.expiresAt === null || offer.expiresAt <= ctx.now) return fail({ ...STAFFING_ERRORS.offerClosed, details: { status: offer.status } });
    if (offer.currentRevisionNo !== input.revisionNo) return fail({ ...STAFFING_ERRORS.staleRevision, details: { currentRevisionNo: offer.currentRevisionNo } });
    const rev = await currentRevision(ctx.tx, offer);
    const terms = offerTermsSchema.safeParse(rev?.terms);
    if (!terms.success) return fail(STAFFING_ERRORS.validation);
    // Re-checks: G5 (offer-scoped restriction), G7 (free hours now, excluding this offer's own reservation), G11.
    const features = await ctx.asWriter('staffing', (w) => findFeatures(w, offer.practitionerId));
    const reasons: string[] = [];
    if (features?.offerRestricted) reasons.push('offers_paused_restriction');
    if (features && freeSeconds({ ...features, committedWeeklySeconds: Math.max(0, features.committedWeeklySeconds - terms.data.hours.expectedWeeklySeconds) }) < terms.data.hours.expectedWeeklySeconds) reasons.push('availability_short');
    const live = await sql(ctx.tx)<{ n: number }[]>`select count(*)::int as n from staffing.placements where practitioner_id = ${offer.practitionerId} and engagement_id = ${offer.engagementId} and status <> 'ended'`;
    if ((live[0]?.n ?? 0) > 0) reasons.push('already_on_engagement');
    if (reasons.length > 0) return fail({ ...STAFFING_ERRORS.noLongerEligible, details: { reasons: reasons.join(',') } });
    return ctx.asWriter('staffing', async (w) => {
      if (!(await markAccepted(w, offer.id, input.revisionNo, ctx.now, input.monitoringPolicyVersionRef))) return fail(STAFFING_ERRORS.staleRevision);
      await ctx.recordAudit({ action: 'edit', objectType: 'offer', objectId: offer.id, objectRef: offer.ref, labOrgId: offer.labOrgId, details: { status: 'accepted', revision_no: input.revisionNo, monitoring_policy_ack: input.monitoringPolicyVersionRef } });
      const e = await ctx.emit(
        StaffingOfferAccepted,
        { offer_id: formatTypedId('ofr', offer.id), engagement_id: formatTypedId('eng', offer.engagementId), practitioner_id: formatTypedId('prc', offer.practitionerId), revision_no: input.revisionNo },
        { aggregateId: offer.id, tenantId: offer.labOrgId, subjectPractitionerId: offer.practitionerId },
      );
      return e.ok ? ok({ offerId: offer.id, revisionNo: input.revisionNo, signBy: offer.expiresAt as string }) : e;
    });
  },
});
