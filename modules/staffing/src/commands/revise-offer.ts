/**
 * staffing.ReviseOffer (14 §3.9; A-08, E-17; C3, I-8). A new append-only revision of a sent offer that never lowers
 * the rate, notice days or worked wind-down example and never removes a document or its plain summary (domain rule
 * and trigger `offer_revisions__never_worse`). The practitioner must re-read: acceptance binds the new number.
 * System revisions follow `labs.engagement.rate_raised` upward (35 R-052).
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingOfferRevised } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { either, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { applyOverrides, changedFields, offerTermsSchema, paysLess, revisionWorsens, termOverridesSchema } from '../domain/offers';
import { guarded, readNumber, sha256Text, sql } from '../infra/db';
import { currentRevision, findOffer, insertRevision, termsHash } from '../infra/offers-repo';
import { staffCan } from '../infra/scope';
import { todayIn } from './_shared';

export const ReviseOffer = defineCommand({
  name: 'staffing.ReviseOffer',
  input: z.object({
    offerId: z.uuid(),
    expectedRevisionNo: z.number().int().min(1),
    termChanges: termOverridesSchema,
    documents: z.array(z.object({ kind: z.enum(['engagement_terms', 'confidentiality', 'client_terms', 'ip_assignment']), versionRef: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/), summaryVersionRef: z.string().min(1), pages: z.number().int().min(1) })).optional(),
    reasoning: z.string().trim().min(1).max(4000),
  }),
  output: z.object({ offerId: z.uuid(), revisionNo: z.number().int(), changedFields: z.array(z.string()) }),
  consequential: false,
  errors: [STAFFING_ERRORS.revisionWorsensTerms.code, STAFFING_ERRORS.conflict.code, STAFFING_ERRORS.offerClosed.code],
  authorize: either(staff('delivery_lead', 'supply_ops'), isSystemActor),
  handler: async (ctx, input) => {
    const offer = await findOffer(ctx.tx, input.offerId);
    if (!offer) return fail(STAFFING_ERRORS.notFound);
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'offers:write', offer.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (offer.status !== 'sent') return fail(STAFFING_ERRORS.offerClosed);
    if (offer.currentRevisionNo !== input.expectedRevisionNo) return fail({ ...STAFFING_ERRORS.conflict, details: { currentRevisionNo: offer.currentRevisionNo } });
    const prev = await currentRevision(ctx.tx, offer);
    const prevTerms = offerTermsSchema.safeParse(prev?.terms);
    if (!prev || !prevTerms.success) return fail(STAFFING_ERRORS.validation);
    const next = { ...applyOverrides(prevTerms.data, input.termChanges), ...(input.documents ? { documents: input.documents } : {}) };
    const worse = revisionWorsens(prevTerms.data, next);
    if (worse) return fail({ ...STAFFING_ERRORS.revisionWorsensTerms, details: { term: worse } });
    const changed = changedFields(prevTerms.data, next);
    if (changed.length === 0) return fail({ ...STAFFING_ERRORS.validation, details: { reason: 'no_change' } });
    const lookback = await readNumber(ctx, 'staffing.pays_less_lookback_days');
    if (!lookback.ok) return lookback;
    // The comparison stays with the earlier revision's placement: a label clears only when the rate is no longer lower (C3).
    const cmp = prev.paysLess
      ? { paysLess: BigInt(next.rate.amountMinor) < BigInt(prev.paysLessComparedRateMinor ?? '0'), comparedPlacementId: null as string | null, comparedRateMinor: prev.paysLessComparedRateMinor }
      : paysLess(next, '', [], todayIn(ctx), lookback.value);
    return ctx.asWriter('staffing', (w) =>
      guarded(w, async (g) => {
        const sha = await termsHash(g, next);
        await insertRevision(g, {
          labOrgId: offer.labOrgId, offerId: offer.id, revisionNo: prev.revisionNo + 1, terms: next, termsSha256: sha, changedFields: changed,
          changeReasonSha256: await sha256Text(g, input.reasoning), paysLess: cmp.paysLess,
          comparedPlacementId: cmp.paysLess ? (cmp.comparedPlacementId ?? (await comparedPlacement(g, offer.id))) : null,
          comparedRateMinor: cmp.paysLess ? cmp.comparedRateMinor : null, windDownExampleMinor: next.ending.windDownExampleMinor,
        });
        await ctx.recordAudit({ action: 'edit', objectType: 'offer', objectId: offer.id, objectRef: offer.ref, labOrgId: offer.labOrgId, subjectPractitionerId: offer.practitionerId, details: { revision_no: prev.revisionNo + 1, changed: changed.join(',') } });
        const e = await ctx.emit(StaffingOfferRevised, { offer_id: formatTypedId('ofr', offer.id), revision_no: prev.revisionNo + 1, changed_fields: changed }, { aggregateId: offer.id, tenantId: offer.labOrgId, subjectPractitionerId: offer.practitionerId });
        return e.ok ? ok({ offerId: offer.id, revisionNo: prev.revisionNo + 1, changedFields: changed }) : e;
      }),
    );
  },
});

async function comparedPlacement(tx: Parameters<typeof termsHash>[0], offerId: string): Promise<string | null> {
  const rows = await sql(tx)<{ id: string | null }[]>`select pays_less_compared_placement_id as id from staffing.offer_revisions where offer_id = ${offerId} and pays_less order by revision_no desc limit 1`;
  return rows[0]?.id ?? null;
}
