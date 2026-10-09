/**
 * `labs.RecordExternalSignature` (13 §5.1.3, §4.3 item 6): a lab's own e-sign tool returned an executed PDF; the
 * delivery lead records it and a second staff member verifies the copy's hash against `pdf_sha256` (2p).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { typedNameHashInput } from '../domain/sow';
import { sha256Hex } from '../infra/hash';
import { getSow, getSowVersion, insertSignature, insertSignatureText } from '../infra/sow-repo';
import { guarded } from '../infra/sql';
import { isStaffWith, staffCan } from './_shared';
import { completeIfExecuted } from './_sow-completion';

export const RecordExternalSignature = defineCommand({
  name: 'labs.RecordExternalSignature',
  input: z.object({
    sowVersionId: z.uuid(),
    executedCopyFileId: z.uuid(),
    executedCopySha256: z.string().regex(/^[0-9a-f]{64}$/),
    signerName: z.string().trim().min(2).max(200),
    signerTitle: z.string().trim().min(1).max(200).nullable().default(null),
    verifiedByStaffUserId: z.uuid(),
  }),
  output: z.object({ signatureId: z.uuid(), executed: z.boolean() }),
  consequential: false,
  errors: labsCodes('EXECUTED_COPY_MISMATCH', 'SAME_PERSON_APPROVAL', 'SOW_NOT_SENT'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const version = await getSowVersion(ctx.tx, input.sowVersionId);
    if (!version) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'sow:write', version.labOrgId))) return labsFail('FORBIDDEN');
    if (input.verifiedByStaffUserId === ctx.actor.userId) return labsFail('SAME_PERSON_APPROVAL');
    if (version.status !== 'sent' || version.contentSha256 === null) return labsFail('SOW_NOT_SENT', { status: version.status });
    if (version.pdfSha256 === null || version.pdfSha256 !== input.executedCopySha256) return labsFail('EXECUTED_COPY_MISMATCH');
    const nameHash = await sha256Hex(typedNameHashInput(version.labOrgId, input.signerName, input.signerTitle));
    return ctx.asWriter('labs', async (w) => {
      await insertSignatureText(w, version.labOrgId, nameHash, input.signerName, input.signerTitle);
      const signed = await guarded(w, async () =>
        insertSignature(w, {
          labOrgId: version.labOrgId, sowVersionId: version.id, party: 'lab', signerUserId: null, signerRole: 'lab_guest_signer', typedNameSha256: nameHash, method: 'lab_esign_upload',
          signedContentSha256: version.contentSha256 as string, reauthAt: null, envelopeRef: null, certificateFileId: null, executedCopyFileId: input.executedCopyFileId,
          verifiedByStaffUserId: input.verifiedByStaffUserId, ipRegion: null, recordedBy: ctx.actor.userId,
        }),
      );
      if (!signed.ok) return signed;
      const sow = await getSow(w, version.sowId);
      await ctx.recordAudit({ action: 'create', objectType: 'sow_signature', objectId: signed.value, labOrgId: version.labOrgId, projectId: sow?.projectId ?? null, clientVisibility: 'visible', details: { method: 'lab_esign_upload', verified_by: input.verifiedByStaffUserId } });
      const done = await completeIfExecuted(ctx, w, version.id);
      if (!done.ok) return done;
      return ok({ signatureId: signed.value, executed: done.value.executed });
    });
  },
});
