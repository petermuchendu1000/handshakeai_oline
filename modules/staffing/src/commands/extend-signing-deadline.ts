/**
 * staffing.ExtendSigningDeadline (14 §3.9 ExpireOffer guard, §4.7 failure paths; E-18): when the signing failure
 * is ours (a republished legal document, a signing outage) the deadline moves later by
 * `staffing.signing_outage_extension_hours`, never earlier; the outage is recorded in the audit log.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { either, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { readNumber } from '../infra/db';
import { extendExpiry, findOffer } from '../infra/offers-repo';
import { staffCan } from '../infra/scope';

export const ExtendSigningDeadline = defineCommand({
  name: 'staffing.ExtendSigningDeadline',
  input: z.object({ offerId: z.uuid(), cause: z.enum(['document_changed', 'signing_outage']) }),
  output: z.object({ offerId: z.uuid(), expiresAt: z.string() }),
  consequential: false,
  authorize: either(isSystemActor, staff('delivery_lead')),
  handler: async (ctx, input) => {
    const offer = await findOffer(ctx.tx, input.offerId);
    if (!offer || offer.expiresAt === null) return fail(STAFFING_ERRORS.notFound);
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'offers:write', offer.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    const hours = await readNumber(ctx, 'staffing.signing_outage_extension_hours');
    if (!hours.ok) return hours;
    const base = offer.expiresAt > ctx.now ? offer.expiresAt : ctx.now;
    const expiresAt = new Date(Date.parse(base) + hours.value * 3_600_000).toISOString();
    return ctx.asWriter('staffing', async (w) => {
      await extendExpiry(w, offer.id, expiresAt);
      await ctx.recordAudit({ action: 'edit', objectType: 'offer', objectId: offer.id, objectRef: offer.ref, labOrgId: offer.labOrgId, details: { signing_deadline_extended: input.cause } });
      return ok({ offerId: offer.id, expiresAt });
    });
  },
});
