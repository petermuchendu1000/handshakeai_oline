/**
 * staffing.ExpireOffer (14 §3.9; job `staffing.expire_offers`): an unanswered offer past `expires_at`, or an
 * accepted one whose signatures are incomplete at the deadline, closes; the practitioner is told ("told, not left
 * pending", A-08). Nothing expires early; the outage extension is applied by ExtendSigningDeadline.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingOfferExpired } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findOffer, markClosed } from '../infra/offers-repo';
import { releaseCommitted } from './decline-offer';

export const ExpireOffer = defineCommand({
  name: 'staffing.ExpireOffer',
  input: z.object({ offerId: z.uuid() }),
  output: z.object({ offerId: z.uuid(), phase: z.enum(['unanswered', 'unsigned']) }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const offer = await findOffer(ctx.tx, input.offerId);
    if (!offer) return fail(STAFFING_ERRORS.notFound);
    if (!['sent', 'accepted'].includes(offer.status) || offer.expiresAt === null || offer.expiresAt >= ctx.now) return fail(STAFFING_ERRORS.invalidTransition);
    const phase = offer.status === 'sent' ? ('unanswered' as const) : ('unsigned' as const);
    return ctx.asWriter('staffing', async (w) => {
      if (!(await markClosed(w, offer.id, 'expired', null))) return fail(STAFFING_ERRORS.invalidTransition);
      await releaseCommitted(w, offer.practitionerId, offer.id);
      const e = await ctx.emit(StaffingOfferExpired, { offer_id: formatTypedId('ofr', offer.id), phase }, { aggregateId: offer.id, tenantId: offer.labOrgId, subjectPractitionerId: offer.practitionerId });
      return e.ok ? ok({ offerId: offer.id, phase }) : e;
    });
  },
});
