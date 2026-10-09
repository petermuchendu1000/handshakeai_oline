/**
 * vetting.LinkQualificationToEngagement and vetting.UnlinkQualificationFromEngagement (12 §5.1; L-05 via 13, E-11).
 * The engagement must exist in that tenant (13 `GetEngagementTerms`; cross-tenant answers 404). Open applications to
 * the engagement get their checklists refreshed (savepoint each).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { bandCode } from '../domain/schemas';
import { listApplicationsWhere } from '../infra/applications-repo';
import { getBandScheme, getQualification, getVersion, linkQualification, unlinkQualification } from '../infra/qualifications-repo';
import { callUpstream, GetEngagementTerms } from '../infra/upstream';
import { applyChecklist } from './checklist';
import { errorsOf, inSavepoint, isStaffWith, vfail } from './support';

const linkInput = z.object({ qualificationId: z.uuid(), labOrgId: z.uuid(), engagementId: z.uuid(), acceptedBandCode: bandCode.optional() });

export const LinkQualificationToEngagement = defineCommand({
  name: 'vetting.LinkQualificationToEngagement',
  input: linkInput,
  output: z.object({ linkId: z.uuid(), created: z.boolean(), refreshed: z.number().int() }),
  consequential: false,
  errors: errorsOf('engagementNotFound', 'bandSchemeInvalid', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['qa_lead', 'supply_ops', 'delivery_lead']),
  handler: async (ctx, input) => {
    const qual = await getQualification(ctx.tx, input.qualificationId);
    if (!qual || qual.currentVersionId === null) return vfail('notFound');
    const terms = await callUpstream(ctx.query, ctx.tx, GetEngagementTerms, { engagementId: input.engagementId });
    if (!terms.available || terms.value.labOrgId !== input.labOrgId) return vfail('engagementNotFound');
    const version = await getVersion(ctx.tx, qual.currentVersionId);
    const scheme = version ? await getBandScheme(ctx.tx, version.bandSchemeId) : null;
    const band = input.acceptedBandCode ?? version?.thresholdBandCode;
    if (!band || !scheme?.bands.some((b) => b.code === band)) return vfail('bandSchemeInvalid');
    const link = await ctx.asWriter('vetting', async (w) => {
      const l = await linkQualification(w, { qualificationId: qual.id, labOrgId: input.labOrgId, engagementId: input.engagementId, acceptedBandCode: band });
      await ctx.recordAudit({ action: l.created ? 'create' : 'edit', objectType: 'qualification_engagement', objectId: l.id, labOrgId: input.labOrgId });
      return l;
    });
    let refreshed = 0;
    for (const app of await listApplicationsWhere(ctx.tx, { statuses: ['in_progress', 'under_review'], engagementId: input.engagementId, limit: 500 })) {
      const r = await inSavepoint(ctx, () => applyChecklist(ctx, app));
      if (r.ok) refreshed += 1;
    }
    return ok({ linkId: link.id, created: link.created, refreshed });
  },
});

export const UnlinkQualificationFromEngagement = defineCommand({
  name: 'vetting.UnlinkQualificationFromEngagement',
  input: linkInput.pick({ qualificationId: true, labOrgId: true, engagementId: true }),
  output: z.object({ unlinked: z.boolean() }),
  consequential: false,
  errors: errorsOf('engagementNotFound'),
  authorize: (actor) => isStaffWith(actor, ['qa_lead', 'supply_ops', 'delivery_lead']),
  handler: async (ctx, input) => {
    const unlinked = await ctx.asWriter('vetting', async (w) => {
      const done = await unlinkQualification(w, input.qualificationId, input.engagementId, ctx.now);
      if (done) await ctx.recordAudit({ action: 'delete', objectType: 'qualification_engagement', objectId: null, labOrgId: input.labOrgId, details: { qualification_id: input.qualificationId, engagement_id: input.engagementId } });
      return done;
    });
    return ok({ unlinked });
  },
});
