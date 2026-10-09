/**
 * staffing.GetSigningDocuments (14 §4.7; E-18; C19). Each document's exact text from 23 with its hash; signing is
 * offered only when the text's hash equals the one in the accepted terms (otherwise "This document changed").
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetSigningDocuments } from '@pantheons/contracts/staffing';
import { isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { callExternal, ContentGetLegalDocumentText } from '../infra/external';
import { currentRevision, findOffer, signaturesOf } from '../infra/offers-repo';
import { placementOfOffer } from '../infra/placements-repo';

export const getSigningDocuments = defineQuery(GetSigningDocuments, {
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const o = await findOffer(ctx.tx, input.offerId);
    if (!o || o.practitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
    const rev = await currentRevision(ctx.tx, o);
    if (!rev) return fail(STAFFING_ERRORS.notFound);
    const sigs = await signaturesOf(ctx.tx, o.id);
    const documents = [];
    for (const d of rev.terms.documents) {
      const text = await callExternal(ctx, ContentGetLegalDocumentText, { versionRef: d.versionRef, summaryVersionRef: d.summaryVersionRef });
      const matches = text.ok && text.value.sha256 === d.sha256;
      documents.push({
        kind: d.kind, versionRef: d.versionRef, sha256: d.sha256, summaryVersionRef: d.summaryVersionRef, pages: d.pages,
        signed: sigs.some((s) => s.signerKind === 'practitioner' && s.documentKind === d.kind && s.documentSha256 === d.sha256),
        countersigned: sigs.some((s) => s.signerKind === 'company' && s.documentKind === d.kind && s.documentSha256 === d.sha256),
        html: matches ? text.value.html : null, summaryHtml: matches ? text.value.summaryHtml : null, textAvailable: matches,
      });
    }
    const placement = await placementOfOffer(ctx.tx, o.id);
    return ok({ offerId: o.id, ref: o.ref, status: o.status, signBy: o.expiresAt, termsSha256: rev.termsSha256, documents, placementId: placement?.id ?? null });
  },
});
