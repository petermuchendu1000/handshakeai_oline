/**
 * `labs.SignSow` (13 §5.1.3, §4.3 items 4–5): a typed signature over the hash the signer saw. Lab signers (and guest
 * signer invites) need MFA and a re-authentication within `labs.signature_reauth_max_age_seconds` (the flow passes
 * `reauthAt` from the verified session token); the company signatory (staff `sow:approve`) signs last. On full
 * execution the same transaction signs the lineage and moves the project (L11).
 */
import { defineCommand, instantSchema, ok, secondsBetween } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { canCountersign, typedNameHashInput } from '../domain/sow';
import { sha256Hex } from '../infra/hash';
import { getSow, getSowVersion, insertSignature, insertSignatureText, listSignatures, signerAlreadySigned } from '../infra/sow-repo';
import { guarded } from '../infra/sql';
import { isLabMember, isStaffWith, labCan, numberParam, staffCan, userOf } from './_shared';
import { completeIfExecuted } from './_sow-completion';

export const SignSow = defineCommand({
  name: 'labs.SignSow',
  input: z.object({
    sowVersionId: z.uuid(),
    typedName: z.string().trim().min(2).max(200),
    signerTitle: z.string().trim().min(1).max(200).nullable().default(null),
    displayedContentSha256: z.string().regex(/^[0-9a-f]{64}$/),
    reauthAt: instantSchema.nullable(),
    ipRegion: z.string().max(64).nullable().default(null),
  }),
  output: z.object({ signatureId: z.uuid(), executed: z.boolean() }),
  consequential: false,
  errors: labsCodes('REAUTH_REQUIRED', 'SIGNATURE_HASH_MISMATCH', 'SIGNER_NOT_AUTHORISED', 'COUNTERSIGN_BEFORE_LAB', 'SOW_NOT_SENT'),
  authorize: (actor) => isLabMember(actor) || isStaffWith(actor, ['legal_approver']),
  handler: async (ctx, input) => {
    const version = await getSowVersion(ctx.tx, input.sowVersionId);
    if (!version) return labsFail('NOT_FOUND');
    const sow = await getSow(ctx.tx, version.sowId);
    if (!sow) return labsFail('NOT_FOUND');
    const party = ctx.actor.kind === 'staff' ? 'pantheons' : 'lab';
    if (party === 'lab') {
      if (ctx.actor.labOrgId !== version.labOrgId) return labsFail('NOT_FOUND');
      if (!(await labCan(ctx.tx, version.labOrgId, 'sow:approve', sow.projectId))) return labsFail('SIGNER_NOT_AUTHORISED');
      if (ctx.actor.aal !== 'aal2') return labsFail('REAUTH_REQUIRED', { need: 'mfa' });
      const maxAge = await numberParam(ctx, 'labs.signature_reauth_max_age_seconds');
      if (!maxAge.ok) return maxAge;
      if (input.reauthAt === null || secondsBetween(input.reauthAt, ctx.now) > maxAge.value.value || secondsBetween(input.reauthAt, ctx.now) < -60) return labsFail('REAUTH_REQUIRED', { maxAgeSeconds: maxAge.value.value });
    } else if (!(await staffCan(ctx.tx, 'sow:approve', version.labOrgId))) {
      return labsFail('SIGNER_NOT_AUTHORISED');
    }
    if (version.status !== 'sent' || version.contentSha256 === null) return labsFail('SOW_NOT_SENT', { status: version.status });
    if (input.displayedContentSha256 !== version.contentSha256) return labsFail('SIGNATURE_HASH_MISMATCH', { currentVersionId: version.id });
    const existing = await listSignatures(ctx.tx, version.id);
    if (party === 'pantheons' && !canCountersign(existing.filter((s) => s.party === 'lab' && s.signedContentSha256 === version.contentSha256).length, version.terms.required_lab_signatures)) {
      return labsFail('COUNTERSIGN_BEFORE_LAB');
    }
    const typedNameSha256 = await sha256Hex(typedNameHashInput(version.labOrgId, input.typedName, input.signerTitle));
    // A guest signer invite (10) is a `lab_guest` membership: it holds `sow:approve` but not `sow_comments:write`.
    const signerRole = party === 'pantheons' ? 'company_signatory' : (await labCan(ctx.tx, version.labOrgId, 'sow_comments:write', sow.projectId)) ? 'lab_signer' : 'lab_guest_signer';
    return ctx.asWriter('labs', async (w) => {
      if (await signerAlreadySigned(w, version.id, userOf(ctx.actor), null)) return labsFail('CONFLICT', { cause: 'already_signed' });
      await insertSignatureText(w, version.labOrgId, typedNameSha256, input.typedName, input.signerTitle);
      const signed = await guarded(w, async () =>
        insertSignature(w, {
          labOrgId: version.labOrgId, sowVersionId: version.id, party, signerUserId: userOf(ctx.actor), signerRole, typedNameSha256, method: 'typed_in_app',
          signedContentSha256: input.displayedContentSha256, reauthAt: input.reauthAt ?? ctx.now, envelopeRef: null, certificateFileId: null, executedCopyFileId: null,
          verifiedByStaffUserId: null, ipRegion: input.ipRegion, recordedBy: ctx.actor.userId,
        }),
      );
      if (!signed.ok) return signed;
      await ctx.recordAudit({ action: 'create', objectType: 'sow_signature', objectId: signed.value, labOrgId: version.labOrgId, projectId: sow.projectId, clientVisibility: 'visible', details: { party, method: 'typed_in_app' } });
      const done = await completeIfExecuted(ctx, w, version.id);
      if (!done.ok) return done;
      return ok({ signatureId: signed.value, executed: done.value.executed });
    });
  },
});

