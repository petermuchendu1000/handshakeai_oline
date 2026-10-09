/**
 * staffing.WithdrawOffer (14 §3.9; A-08, E-17). A delivery lead with a reason code, or the system when the
 * engagement closed. An accepted offer is withdrawn only for `engagement_closed` (trigger). Never to replace it
 * with worse terms: that is a new offer labelled "pays less" (C3). The place is released.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingOfferWithdrawn } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { either, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findOffer, markClosed } from '../infra/offers-repo';
import { staffCan } from '../infra/scope';

export const WITHDRAW_REASONS = ['engagement_closed', 'places_filled_by_error', 'terms_correction', 'practitioner_ineligible'] as const;

export const WithdrawOffer = defineCommand({
  name: 'staffing.WithdrawOffer',
  input: z.object({ offerId: z.uuid(), reasonCode: z.enum(WITHDRAW_REASONS) }),
  output: z.object({ offerId: z.uuid() }),
  consequential: false,
  errors: [STAFFING_ERRORS.offerClosed.code],
  authorize: either(staff('delivery_lead', 'supply_ops'), isSystemActor),
  handler: async (ctx, input) => {
    const offer = await findOffer(ctx.tx, input.offerId);
    if (!offer) return fail(STAFFING_ERRORS.notFound);
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'offers:write', offer.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (!['draft', 'sent', 'accepted'].includes(offer.status)) return fail(STAFFING_ERRORS.offerClosed);
    if (offer.status === 'accepted' && input.reasonCode !== 'engagement_closed') return fail(STAFFING_ERRORS.offerClosed);
    return ctx.asWriter('staffing', async (w) => {
      if (!(await markClosed(w, offer.id, 'withdrawn', input.reasonCode))) return fail(STAFFING_ERRORS.offerClosed);
      await ctx.recordAudit({ action: 'edit', objectType: 'offer', objectId: offer.id, objectRef: offer.ref, labOrgId: offer.labOrgId, subjectPractitionerId: offer.practitionerId, details: { status: 'withdrawn', reason_code: input.reasonCode } });
      if (offer.status === 'draft') return ok({ offerId: offer.id });
      const e = await ctx.emit(StaffingOfferWithdrawn, { offer_id: formatTypedId('ofr', offer.id), reason_code: input.reasonCode }, { aggregateId: offer.id, tenantId: offer.labOrgId, subjectPractitionerId: offer.practitionerId });
      return e.ok ? ok({ offerId: offer.id }) : e;
    });
  },
});
