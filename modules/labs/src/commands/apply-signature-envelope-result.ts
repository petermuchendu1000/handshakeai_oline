/**
 * `labs.ApplySignatureEnvelopeResult` (13 §5.1.3, §4.3 item 6): the Documenso ACL reports a completed envelope; the
 * signature is accepted only when the completed document's hash equals the version's `pdf_sha256`
 * (`LABS.ENVELOPE_HASH_MISMATCH` otherwise: alert, no signature). Idempotent on envelope + signer.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getSow, getSowVersion, insertSignature, insertSignatureText, signerAlreadySigned } from '../infra/sow-repo';
import { guarded } from '../infra/sql';
import { isSystemActor } from './_shared';
import { completeIfExecuted } from './_sow-completion';

export const DOCUMENSO_CONSUMER = 'labs.on_documenso_document_completed';

export const ApplySignatureEnvelopeResult = defineCommand({
  name: 'labs.ApplySignatureEnvelopeResult',
  input: z.object({
    sowVersionId: z.uuid(),
    envelopeRef: z.string().min(1).max(200),
    signerEmailSha256: z.string().regex(/^[0-9a-f]{64}$/),
    signerNameSha256: z.string().regex(/^[0-9a-f]{64}$/),
    signerName: z.string().trim().min(1).max(200),
    completedFileId: z.uuid().nullable().default(null),
    completedSha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  output: z.object({ accepted: z.boolean(), executed: z.boolean() }),
  consequential: false,
  errors: labsCodes('ENVELOPE_HASH_MISMATCH', 'SOW_NOT_SENT'),
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      const version = await getSowVersion(w, input.sowVersionId);
      if (!version) return labsFail('NOT_FOUND');
      if (version.status !== 'sent' || version.contentSha256 === null) return labsFail('SOW_NOT_SENT', { status: version.status });
      if (version.pdfSha256 === null || version.pdfSha256 !== input.completedSha256) return labsFail('ENVELOPE_HASH_MISMATCH');
      if (await signerAlreadySigned(w, version.id, null, input.envelopeRef)) return ok({ accepted: false, executed: false });
      await insertSignatureText(w, version.labOrgId, input.signerNameSha256, input.signerName, null);
      const signed = await guarded(w, async () =>
        insertSignature(w, {
          labOrgId: version.labOrgId, sowVersionId: version.id, party: 'lab', signerUserId: null, signerRole: 'lab_guest_signer', typedNameSha256: input.signerNameSha256,
          method: 'documenso', signedContentSha256: version.contentSha256 as string, reauthAt: null, envelopeRef: input.envelopeRef, certificateFileId: input.completedFileId,
          executedCopyFileId: null, verifiedByStaffUserId: null, ipRegion: null, recordedBy: null,
        }),
      );
      if (!signed.ok) return signed;
      const sow = await getSow(w, version.sowId);
      await ctx.recordAudit({ action: 'create', objectType: 'sow_signature', objectId: signed.value, labOrgId: version.labOrgId, projectId: sow?.projectId ?? null, clientVisibility: 'visible', details: { method: 'documenso' } });
      const done = await completeIfExecuted(ctx, w, version.id);
      if (!done.ok) return done;
      return ok({ accepted: true, executed: done.value.executed });
    }),
});
