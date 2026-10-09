/**
 * staffing.DeclineOffer (14 §3.9; E-17). Optional reasons are stored and never used by matching (F5): "This doesn't
 * affect your standing or future offers". The place goes back to the queue.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingOfferDeclined } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { sql } from '../infra/db';
import { findOffer, markDeclined } from '../infra/offers-repo';

export const DeclineOffer = defineCommand({
  name: 'staffing.DeclineOffer',
  input: z.object({ offerId: z.uuid(), reasonCodes: z.array(z.enum(['rate', 'hours', 'timing', 'content', 'other'])).max(5).default([]) }),
  output: z.object({ offerId: z.uuid() }),
  consequential: false,
  errors: [STAFFING_ERRORS.offerClosed.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const offer = await findOffer(ctx.tx, input.offerId);
    if (!offer || offer.practitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
    if (offer.status !== 'sent') return fail(STAFFING_ERRORS.offerClosed);
    return ctx.asWriter('staffing', async (w) => {
      if (!(await markDeclined(w, offer.id, ctx.now, [...new Set(input.reasonCodes)]))) return fail(STAFFING_ERRORS.offerClosed);
      await releaseCommitted(w, offer.practitionerId, offer.id);
      await ctx.recordAudit({ action: 'edit', objectType: 'offer', objectId: offer.id, objectRef: offer.ref, labOrgId: offer.labOrgId, details: { status: 'declined' } });
      const e = await ctx.emit(StaffingOfferDeclined, { offer_id: formatTypedId('ofr', offer.id), reason_codes: [...new Set(input.reasonCodes)] }, { aggregateId: offer.id, tenantId: offer.labOrgId, subjectPractitionerId: offer.practitionerId });
      return e.ok ? ok({ offerId: offer.id }) : e;
    });
  },
});

/** The offer's expected hours leave the practitioner's committed hours (F2). */
export async function releaseCommitted(w: Parameters<typeof sql>[0], practitionerId: string, offerId: string): Promise<void> {
  await sql(w)`update staffing.candidate_features f set committed_weekly_seconds = greatest(0, f.committed_weekly_seconds - coalesce((
      select (r.terms #>> '{hours,expectedWeeklySeconds}')::int from staffing.offers o join staffing.offer_revisions r on r.offer_id = o.id and r.revision_no = o.current_revision_no
       where o.id = ${offerId}), 0))
    where f.practitioner_id = ${practitionerId}`;
}
