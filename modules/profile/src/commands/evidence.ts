/**
 * Evidence files for credential checks (11 §2.2 `document_file_id`, §4.3 item 2, §4.4 item 2): a practitioner's document
 * for an issuer with no public lookup (E-03), a registry snapshot (system) or the capture tool's page capture (A-04
 * staff; staff never upload their own screenshots). Bucket `evidence`; 26's scan makes the file attachable.
 * [decided in build: 11 names the uploads, not the commands.]
 */
import { defineCommand, fail, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { PROFILE_ERRORS } from '../domain/errors';
import { fileFacts, finaliseUpload, newId, numberParam, registerUpload } from '../infra/kernel';
import { findCredential } from '../infra/credentials-repo';
import { isOwnPractitioner, isStaffWith, staffCan } from './authorize';

export const EVIDENCE_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'text/html', 'application/json'] as const;

export const RegisterEvidenceFile = defineCommand({
  name: 'profile.RegisterEvidenceFile',
  input: z.object({ purpose: z.enum(['credential_document', 'registry_snapshot', 'lookup_capture']), credentialId: z.uuid().nullable(), practitionerId: z.uuid().nullable(), fileName: z.string().trim().min(1).max(200), mimeType: z.enum(EVIDENCE_MIME_TYPES), sizeBytes: z.number().int().positive() }),
  output: z.object({ fileId: z.uuid(), objectPath: z.string(), bucket: z.literal('evidence') }),
  consequential: false,
  errors: [PROFILE_ERRORS.cvTooLarge.code],
  authorize: (actor, input) =>
    (input.purpose === 'credential_document' && isOwnPractitioner(actor)) ||
    (input.purpose === 'registry_snapshot' && isSystem(actor)) ||
    (input.purpose === 'lookup_capture' && isStaffWith('verification_officer')(actor)),
  handler: async (ctx, input) => {
    let practitionerId = ctx.actor.kind === 'practitioner' ? (ctx.actor.practitionerId as string) : input.practitionerId;
    if (input.credentialId) {
      const c = await findCredential(ctx.tx, input.credentialId);
      if (!c) return fail(PROFILE_ERRORS.notFound);
      if (ctx.actor.kind === 'practitioner' && c.practitionerId !== practitionerId) return fail(PROFILE_ERRORS.notFound);
      if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'credentials:decide', c.fieldId))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
      practitionerId = c.practitionerId;
    }
    if (!practitionerId) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' });
    const max = await numberParam(ctx, 'profile.cv_max_bytes');
    if (!max.ok) return max;
    if (input.sizeBytes > max.value.value) return fail({ ...PROFILE_ERRORS.cvTooLarge, details: { sizeBytes: input.sizeBytes, maxBytes: max.value.value } });
    const extension = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'text/html': 'html', 'application/json': 'json' }[input.mimeType];
    const owner = practitionerId;
    return ctx.asWriter('profile', async (w) => {
      const ownerId = input.credentialId ?? (await newId(w));
      const f = await registerUpload(w, { bucket: 'evidence', ownerType: input.credentialId ? 'credential' : 'credential_document', ownerId, practitionerId: owner, classification: 'pii_direct', mimeType: input.mimeType, sizeBytes: input.sizeBytes, maxBytes: max.value.value, fileName: input.fileName, extension, userId: ctx.actor.userId, accessPermission: 'credentials:read' });
      await ctx.recordAudit({ action: 'upload', objectType: 'evidence_file', objectId: f.fileId, subjectPractitionerId: owner, details: { purpose: input.purpose } });
      return ok({ fileId: f.fileId, objectPath: f.objectPath, bucket: 'evidence' as const });
    });
  },
});

export const FinaliseEvidenceFile = defineCommand({
  name: 'profile.FinaliseEvidenceFile',
  input: z.object({ fileId: z.uuid(), sizeBytes: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/), sniffedMimeType: z.string().nullable() }),
  output: z.object({ finalised: z.literal(true) }),
  consequential: false,
  authorize: (actor) => isOwnPractitioner(actor) || isSystem(actor) || isStaffWith('verification_officer')(actor),
  handler: async (ctx, input) => {
    const f = await fileFacts(ctx.tx, input.fileId);
    if (!f || f.bucket !== 'evidence') return fail(PROFILE_ERRORS.notFound);
    if (f.status !== 'pending_upload') return fail(PROFILE_ERRORS.invalidTransition);
    return ctx.asWriter('profile', async (w) => {
      await finaliseUpload(w, input.fileId, input.sizeBytes, input.sha256, input.sniffedMimeType);
      return ok({ finalised: true as const });
    });
  },
});
