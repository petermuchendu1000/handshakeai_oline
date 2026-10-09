/**
 * staffing.GetOffer (14 §5.2; E-17). The current revision's terms with the diff against the previous one (the
 * practitioner must re-read a revised offer), "pays less" with its comparison (C3), the documents, and "why you got
 * this offer" from the run that produced it (practitioner audience only), or the manual reason.
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetOffer } from '@pantheons/contracts/staffing';
import { either, isPractitioner, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findCandidate } from '../infra/matching-repo';
import { findOffer, revisionsOf, signaturesOf } from '../infra/offers-repo';
import { placementOfOffer } from '../infra/placements-repo';

export const getOffer = defineQuery(GetOffer, {
  authorize: either(isPractitioner, staff('delivery_lead', 'supply_ops', 'support_agent', 'practitioner_advocate')),
  handler: async (ctx, input) => {
    const o = await findOffer(ctx.tx, input.offerId);
    if (!o) return fail(STAFFING_ERRORS.notFound);
    const revs = await revisionsOf(ctx.tx, o.id);
    const cur = revs.find((r) => r.revisionNo === o.currentRevisionNo);
    if (!cur) return fail(STAFFING_ERRORS.notFound);
    const prev = revs.find((r) => r.revisionNo === o.currentRevisionNo - 1) ?? null;
    const sigs = await signaturesOf(ctx.tx, o.id);
    const cand = o.matchCandidateId ? await findCandidate(ctx.tx, o.matchCandidateId) : null;
    const placement = await placementOfOffer(ctx.tx, o.id);
    const own = ctx.actor.kind === 'practitioner';
    return ok({
      offerId: o.id, ref: o.ref, status: o.status, revisionNo: cur.revisionNo, terms: cur.terms as unknown as Record<string, unknown>, termsSha256: cur.termsSha256,
      changedFields: cur.changedFields, previousTerms: prev ? (prev.terms as unknown as Record<string, unknown>) : null, paysLess: cur.paysLess,
      paysLessComparedRateMinor: cur.paysLessComparedRateMinor, belowPrivateMinimum: o.belowPrivateMinimum, expiresAt: o.expiresAt, sentAt: o.sentAt, acceptedAt: o.acceptedAt,
      withdrawnReasonCode: o.withdrawnReasonCode, manual: o.matchCandidateId === null,
      reasons: (cand?.reasons ?? []).filter((r) => (own ? r.audience !== 'staff' : r.audience !== 'practitioner')),
      documents: cur.terms.documents.map((d) => ({
        kind: d.kind, versionRef: d.versionRef, sha256: d.sha256, summaryVersionRef: d.summaryVersionRef, pages: d.pages,
        signed: sigs.some((s) => s.signerKind === 'practitioner' && s.documentKind === d.kind && s.documentSha256 === d.sha256),
        countersigned: sigs.some((s) => s.signerKind === 'company' && s.documentKind === d.kind && s.documentSha256 === d.sha256),
      })),
      placementId: placement?.id ?? null,
    });
  },
});
