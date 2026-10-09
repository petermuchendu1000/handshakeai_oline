/**
 * staffing.CountersignDocument (14 §4.7; job `staffing.countersign_documents`): the company's signature is its own
 * row over the same document hash, written by the system; the placement never waits for it.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { guarded, sql } from '../infra/db';
import { insertSignature, putSignatureText } from '../infra/offers-repo';

export const CountersignDocument = defineCommand({
  name: 'staffing.CountersignDocument',
  input: z.object({ signatureId: z.uuid(), signatoryUserId: z.uuid(), signatoryName: z.string().trim().min(2).max(200) }),
  output: z.object({ countersignatureId: z.uuid().nullable() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const rows = await sql(ctx.tx)<{ lab_org_id: string; offer_id: string; document_kind: string; document_version_ref: string; document_sha256: string; summary_version_ref: string | null; offer_terms_sha256: string; decision_record_id: string; signer_kind: string }[]>`
      select lab_org_id, offer_id, document_kind, document_version_ref, document_sha256, summary_version_ref, offer_terms_sha256, decision_record_id, signer_kind
        from staffing.document_signatures where id = ${input.signatureId}`;
    const s = rows[0];
    if (!s || s.signer_kind !== 'practitioner') return fail(STAFFING_ERRORS.notFound);
    return ctx.asWriter('staffing', (w) =>
      guarded(w, async (g) => {
        const typed = await putSignatureText(g, s.lab_org_id, 'typed_name', input.signatoryName);
        const id = await insertSignature(g, {
          labOrgId: s.lab_org_id, offerId: s.offer_id, placementId: null, documentKind: s.document_kind, documentVersionRef: s.document_version_ref, documentSha256: s.document_sha256,
          summaryVersionRef: s.summary_version_ref, offerTermsSha256: s.offer_terms_sha256, signerKind: 'company', signerUserId: input.signatoryUserId, typedNameSha256: typed,
          profileConfirmationSha256: null, signedAt: ctx.now, ipRegion: null, decisionRecordId: s.decision_record_id,
        });
        return ok({ countersignatureId: id });
      }),
    );
  },
});
