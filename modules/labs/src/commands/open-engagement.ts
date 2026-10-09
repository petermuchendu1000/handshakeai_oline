/**
 * `labs.OpenEngagement` (13 §5.1.5, §3.13, §3.14, §4.8 item 2; L9): facts complete, description sections complete,
 * project phase allows and not paused, SOW signed, Standard live or scheduled, workflow active; engagement `open`,
 * listing `live`, `labs.engagement.opened`. Search indexing (26 `IndexDocument`) runs when 26 registers it.
 */
import { LabsEngagementOpened } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { descriptionComplete, listingFactsMissing, openProblems } from '../domain/engagements';
import { labsCodes, labsFail } from '../domain/errors';
import { getEngagement, getListingForEngagement, setEngagementStatus, setListingStatus } from '../infra/engagements-repo';
import { getProject, getWorkflowForProject } from '../infra/projects-repo';
import { signedVersionForProject } from '../infra/sow-repo';
import { guarded } from '../infra/sql';
import { listVersions } from '../infra/standards-repo';
import { isStaffWith, staffCan, tid } from './_shared';

export const OpenEngagement = defineCommand({
  name: 'labs.OpenEngagement',
  input: z.object({ engagementId: z.uuid() }),
  output: z.object({ engagementId: z.uuid(), listingSlug: z.string() }),
  consequential: false,
  errors: labsCodes('LISTING_FACTS_INCOMPLETE', 'ENGAGEMENT_NOT_OPENABLE', 'WIND_DOWN_BILLING_MISMATCH'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const e = await getEngagement(ctx.tx, input.engagementId);
    if (!e) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'engagements:write', e.labOrgId))) return labsFail('FORBIDDEN');
    const project = await getProject(ctx.tx, e.projectId);
    const listing = await getListingForEngagement(ctx.tx, e.id);
    if (!project || !listing) return labsFail('NOT_FOUND');
    const versions = await listVersions(ctx.tx, e.standardId);
    const workflow = await getWorkflowForProject(ctx.tx, project.id);
    const signed = await signedVersionForProject(ctx.tx, project.id);
    const factsMissing = listingFactsMissing({ rateMinor: e.rateMinor, hoursPerWeekMin: e.hoursPerWeekMin, hoursPerWeekMax: e.hoursPerWeekMax, expectedLengthDays: e.expectedLengthDays, noticeDays: e.noticeDays, eligibleCountryCodes: e.eligibleCountryCodes, monitoringPolicy: e.monitoringPolicy, sectorLabel: e.sectorLabel });
    const problems = openProblems({
      status: e.status, projectPhase: project.phase, projectPaused: project.isPaused, sowSigned: signed !== null,
      standardLiveOrScheduled: versions.some((v) => v.status === 'live' || v.status === 'scheduled'), workflowActive: workflow?.activeVersionId != null,
      factsMissing, descriptionMissing: descriptionComplete(listing.description),
    });
    if (e.closeReason === 'staff_decision' && e.status === 'draft') problems.push('not_openable_status');
    if (problems.length > 0) return labsFail(factsMissing.length > 0 || problems.some((p) => p.startsWith('section:')) ? 'LISTING_FACTS_INCOMPLETE' : 'ENGAGEMENT_NOT_OPENABLE', { problems });
    return ctx.asWriter('labs', async (w) => {
      const opened = await guarded(w, async () => setEngagementStatus(w, e.id, ['draft', 'closed'], 'open'));
      if (!opened.ok) return opened;
      if (!opened.value) return labsFail('ENGAGEMENT_NOT_OPENABLE');
      await setListingStatus(w, e.id, ['unpublished', 'closed'], 'live');
      const fieldIds = Array.isArray(e.requirements['fieldIds']) ? (e.requirements['fieldIds'] as string[]) : [];
      const emitted = await ctx.emit(LabsEngagementOpened, { engagement_id: tid('eng', e.id), project_id: tid('prj', e.projectId), listing_slug: listing.slug, field_ids: fieldIds }, { aggregateId: e.id, tenantId: e.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'publish', objectType: 'engagement', objectId: e.id, labOrgId: e.labOrgId, projectId: e.projectId, clientVisibility: 'visible', details: { listing_slug: listing.slug } });
      return ok({ engagementId: e.id, listingSlug: listing.slug });
    });
  },
});
