/**
 * staffing.SignEngagementDocuments (14 §4.7; E-18; C19, I-17). In-house typed signature (ADR-0006): each signature
 * stores the SHA-256 of the exact rendered document and the accepted revision's terms hash; a document whose hash
 * changed since the revision is refused (`STAFFING.DOCUMENT_CHANGED`, the trigger backs it up). The typed name must
 * equal the legal name held by 11; the name text goes to the salted erasable companion (R-126). One DR
 * `SIGN/engagement_document` per document; after the last practitioner signature the placement starts in the same
 * transaction (rate lock, DR `PLACEMENT/start`).
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { namesMatch, offerTermsSchema } from '../domain/offers';
import { guarded } from '../infra/db';
import { callExternal, ProfileGetProfile } from '../infra/external';
import { currentRevision, findOffer, insertSignature, putSignatureText, signaturesOf } from '../infra/offers-repo';
import { startPlacement } from './_placement-start';
import { decide } from './_shared';

export const SignEngagementDocuments = defineCommand({
  name: 'staffing.SignEngagementDocuments',
  input: z.object({
    offerId: z.uuid(),
    documents: z
      .array(z.object({ documentKind: z.enum(['engagement_terms', 'confidentiality', 'client_terms', 'ip_assignment']), documentSha256: z.string().regex(/^[0-9a-f]{64}$/), typedName: z.string().trim().min(2).max(200), profileConfirmation: z.string().trim().min(1).max(500).nullable().default(null) }))
      .min(1)
      .max(4),
    ipRegion: z.string().regex(/^[A-Za-z]{2}(-[A-Za-z0-9]{1,8})?$/).nullable().default(null),
  }),
  output: z.object({ signed: z.number().int(), remaining: z.array(z.string()), placementId: z.uuid().nullable() }),
  consequential: true,
  reasonFamily: 'SIGN',
  commitments: ['C19'],
  errors: [STAFFING_ERRORS.documentChanged.code, STAFFING_ERRORS.nameMismatch.code, STAFFING_ERRORS.offerClosed.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const offer = await findOffer(ctx.tx, input.offerId);
    if (!offer || offer.practitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
    if (offer.status !== 'accepted' || offer.expiresAt === null || offer.expiresAt <= ctx.now) return fail(STAFFING_ERRORS.offerClosed);
    const rev = await currentRevision(ctx.tx, offer);
    const terms = offerTermsSchema.safeParse(rev?.terms);
    if (!rev || !terms.success) return fail(STAFFING_ERRORS.validation);
    // The legal name held by 11 (owner read, E-18 "locked"); unavailable or missing ⇒ no signature.
    const profile = await callExternal(ctx, ProfileGetProfile, {});
    if (!profile.ok) return profile;
    const legalName = profile.value.identity?.legalName ?? null;
    if (legalName === null) return fail(STAFFING_ERRORS.nameMismatch);
    for (const d of input.documents) {
      const listed = terms.data.documents.find((x) => x.kind === d.documentKind);
      if (!listed || listed.sha256 !== d.documentSha256) return fail({ ...STAFFING_ERRORS.documentChanged, details: { documentKind: d.documentKind } });
      if (!namesMatch(d.typedName, legalName)) return fail(STAFFING_ERRORS.nameMismatch);
    }
    let signed = 0;
    for (const d of input.documents) {
      const listed = terms.data.documents.find((x) => x.kind === d.documentKind) as (typeof terms.data.documents)[number];
      const dr = await decide(ctx, {
        action: 'SIGN/engagement_document', reasoning: `Typed signature of ${d.documentKind} for the accepted terms.`,
        subject: { type: 'offer', id: offer.id }, subjectPractitionerId: offer.practitionerId, labOrgId: offer.labOrgId, commitments: ['C19'],
        facts: { document_kind: d.documentKind, document_sha256: d.documentSha256, document_version_ref: listed.versionRef, offer_terms_sha256: rev.termsSha256 },
      });
      if (!dr.ok) return dr;
      const r = await ctx.asWriter('staffing', (w) =>
        guarded(w, async (g) => {
          const typed = await putSignatureText(g, offer.labOrgId, 'typed_name', d.typedName);
          const confirmation = d.profileConfirmation ? await putSignatureText(g, offer.labOrgId, 'profile_confirmation', d.profileConfirmation) : null;
          const id = await insertSignature(g, {
            labOrgId: offer.labOrgId, offerId: offer.id, placementId: null, documentKind: d.documentKind, documentVersionRef: listed.versionRef, documentSha256: d.documentSha256,
            summaryVersionRef: listed.summaryVersionRef, offerTermsSha256: rev.termsSha256, signerKind: 'practitioner', signerUserId: ctx.actor.userId as string,
            typedNameSha256: typed, profileConfirmationSha256: confirmation, signedAt: ctx.now, ipRegion: input.ipRegion, decisionRecordId: dr.value,
          });
          if (id) await ctx.recordAudit({ action: 'create', objectType: 'document_signature', objectId: id, labOrgId: offer.labOrgId, decisionRecordId: dr.value, details: { document_kind: d.documentKind } });
          return ok(id !== null);
        }),
      );
      if (!r.ok) return r;
      if (r.value) signed += 1;
    }
    const all = await ctx.asWriter('staffing', (w) => signaturesOf(w, offer.id));
    const remaining = terms.data.documents.filter((d) => !all.some((s) => s.signerKind === 'practitioner' && s.documentKind === d.kind && s.documentSha256 === d.sha256)).map((d) => d.kind);
    if (remaining.length > 0) return ok({ signed, remaining, placementId: null });
    const started = await startPlacement(ctx, offer.id);
    if (!started.ok) return started;
    return ok({ signed, remaining, placementId: started.value.placementId });
  },
});
