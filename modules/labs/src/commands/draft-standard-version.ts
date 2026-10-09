/**
 * `labs.DraftStandardVersion` (13 §5.1.4, §3.8, §3.9): a new Standard (`active`) with its first draft, or the next
 * draft of an existing Standard copying the clauses of its base (default: the live version). One open draft or
 * in-review version per Standard (`LABS.STANDARD_DRAFT_OPEN`).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { slugSchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { HOUSE_DEFAULT_SCORING_SCHEME, nextVersionLabel } from '../domain/standards';
import { getProject } from '../infra/projects-repo';
import { copyClauses, getStandard, getStandardVersion, insertStandard, insertVersion, maxVersion, openVersionFor, slugTaken } from '../infra/standards-repo';
import { actorKindOf, isLabOrStaff } from './_shared';
import { standardsWriteAccess } from './_standards-access';

export const DraftStandardVersion = defineCommand({
  name: 'labs.DraftStandardVersion',
  input: z.object({
    standardId: z.uuid().nullable().default(null),
    newStandard: z.object({ projectId: z.uuid(), title: z.string().trim().min(1).max(200), slug: slugSchema, fieldId: z.uuid() }).nullable().default(null),
    basedOnVersionId: z.uuid().nullable().default(null),
  }).refine((v) => (v.standardId === null) !== (v.newStandard === null), { message: 'standardId or newStandard' }),
  output: z.object({ standardId: z.uuid(), standardVersionId: z.uuid(), versionLabel: z.string() }),
  consequential: false,
  errors: labsCodes('STANDARD_DRAFT_OPEN', 'CONFLICT'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    let labOrgId: string;
    let projectId: string;
    const existing = input.standardId ? await getStandard(ctx.tx, input.standardId) : null;
    if (input.standardId) {
      if (!existing) return labsFail('NOT_FOUND');
      labOrgId = existing.labOrgId;
      projectId = existing.projectId;
    } else {
      const project = await getProject(ctx.tx, (input.newStandard as NonNullable<typeof input.newStandard>).projectId);
      if (!project) return labsFail('NOT_FOUND');
      labOrgId = project.labOrgId;
      projectId = project.id;
    }
    const access = await standardsWriteAccess(ctx, labOrgId, projectId);
    if (!access.ok) return access;
    return ctx.asWriter('labs', async (w) => {
      let standardId: string;
      if (existing) {
        if (existing.status === 'retired') return labsFail('STANDARD_IMMUTABLE', { status: 'retired' });
        standardId = existing.id;
        const open = await openVersionFor(w, standardId);
        if (open) return labsFail('STANDARD_DRAFT_OPEN', { standardVersionId: open.id });
      } else {
        const n = input.newStandard as NonNullable<typeof input.newStandard>;
        if (await slugTaken(w, projectId, n.slug)) return labsFail('CONFLICT', { slug: n.slug });
        standardId = await insertStandard(w, { labOrgId, projectId, title: n.title, slug: n.slug, fieldId: n.fieldId });
      }
      const standard = await getStandard(w, standardId);
      const baseId = input.basedOnVersionId ?? standard?.liveVersionId ?? null;
      const base = baseId ? await getStandardVersion(w, baseId) : null;
      if (baseId && (!base || base.standardId !== standardId)) return labsFail('NOT_FOUND');
      const last = await maxVersion(w, standardId);
      const versionLabel = nextVersionLabel(last.label, null);
      const versionId = await insertVersion(w, {
        labOrgId, standardId, versionNo: last.versionNo + 1, versionLabel, basedOnVersionId: base?.id ?? null,
        scoringScheme: base?.scoringScheme ?? HOUSE_DEFAULT_SCORING_SCHEME, authorActorKind: actorKindOf(ctx.actor) === 'system' ? 'staff' : actorKindOf(ctx.actor),
      });
      if (base) await copyClauses(w, base.id, versionId, labOrgId);
      await ctx.recordAudit({ action: 'create', objectType: 'standard_version', objectId: versionId, labOrgId, projectId, details: { version_label: versionLabel } });
      return ok({ standardId, standardVersionId: versionId, versionLabel });
    });
  },
});
