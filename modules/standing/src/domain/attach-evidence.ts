/**
 * Kernel command `standing.AttachEvidence` (18 §5.1): input contract and mapping onto
 * `standing.attach_evidence(jsonb)`. Pure.
 */
import { toUuid, type ActorContext } from '@pantheons/kernel';
import { z } from 'zod';

export const EVIDENCE_SOURCES = [
  'ts_case', 'authenticity_investigation', 'authenticity_detector', 'credential_check', 'registry_snapshot', 'work_log',
  'submission', 'review', 'challenge', 'pay_line', 'practitioner_upload', 'external_report', 'staff_note_export', 'system_snapshot',
] as const;
export const EVIDENCE_MEDIA_KINDS = ['document', 'image', 'json_snapshot', 'text_excerpt', 'archive', 'audio', 'video'] as const;

const id = z.string().min(1);

export const attachEvidenceInputSchema = z.object({
  fileId: id,
  /** When given, must equal the SHA-256 26 recorded for the file (`STANDING.HASH_MISMATCH`). */
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  source: z.enum(EVIDENCE_SOURCES),
  sourceRef: z.object({ type: z.string().min(1).max(60), id }).optional(),
  capturedAt: z.string().datetime({ offset: true }).optional(),
  mediaKind: z.enum(EVIDENCE_MEDIA_KINDS),
  /** Required text description or alt text for image, audio and video (A-22). Erasable text, stored by hash. */
  description: z.string().max(2000).optional(),
  subjectPractitionerId: id.optional(),
  labOrgId: id.optional(),
});
export type AttachEvidenceInput = z.input<typeof attachEvidenceInputSchema>;

export interface AttachedEvidence {
  /** `evd_…` */
  readonly evidenceItemId: string;
  readonly isExisting: boolean;
}

/** Who captured the artefact: the request's actor, or `system` for jobs. */
export function capturedBy(actor: ActorContext): { kind: 'staff' | 'practitioner' | 'system'; userId: string | null } | null {
  if (actor.kind === 'system') return { kind: 'system', userId: null };
  if (actor.kind === 'staff') return { kind: 'staff', userId: actor.userId };
  if (actor.kind === 'practitioner') return { kind: 'practitioner', userId: actor.userId };
  return null;
}

export function toAttachEvidenceSqlInput(input: z.output<typeof attachEvidenceInputSchema>, actor: ActorContext): Record<string, unknown> | null {
  const by = capturedBy(actor);
  if (!by) return null;
  return {
    fileId: toUuid(input.fileId),
    ...(input.contentSha256 ? { contentSha256: input.contentSha256 } : {}),
    source: input.source,
    sourceRef: input.sourceRef ? { type: input.sourceRef.type, id: toUuid(input.sourceRef.id) } : null,
    capturedAt: input.capturedAt ?? null,
    mediaKind: input.mediaKind,
    description: input.description ?? null,
    locale: actor.locale.split('-')[0]?.toLowerCase() ?? 'en',
    capturedBy: by,
    actor: { kind: actor.kind, systemJob: actor.kind === 'system' ? (actor.job ?? null) : null },
    subjectPractitionerId: input.subjectPractitionerId ? toUuid(input.subjectPractitionerId) : null,
    labOrgId: input.labOrgId ? toUuid(input.labOrgId) : null,
    correlationId: toUuid(actor.correlationId),
  };
}
