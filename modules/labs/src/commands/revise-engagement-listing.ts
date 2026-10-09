/**
 * `labs.ReviseEngagementListing` (13 §5.1.5, §4.8 item 5): non-term fields only (description, places, closing
 * date, indexability, the places-count display). Terms change only through RaiseEngagementRate and notices (C3).
 */
import { LabsEngagementListingRevised } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { contractSummarySchema, listingDescriptionSchema } from '../domain/engagements';
import { labsCodes, labsFail } from '../domain/errors';
import { getEngagement, getListingForEngagement, setPlacesAndClosing, updateListing } from '../infra/engagements-repo';
import { isStaffWith, staffCan, tid } from './_shared';

const TERM_KEYS = ['rateMinor', 'rateUnit', 'currency', 'noticeDays', 'monitoringPolicy', 'sectorLabel', 'isProtected', 'standardId', 'hoursPerWeekMin', 'hoursPerWeekMax', 'expectedEndOn', 'eligibleCountryCodes'];

export const ReviseEngagementListing = defineCommand({
  name: 'labs.ReviseEngagementListing',
  input: z
    .object({
      engagementId: z.uuid(),
      lockVersion: z.number().int().nonnegative(),
      description: listingDescriptionSchema.optional(),
      contractSummary: contractSummarySchema.optional(),
      placesCount: z.number().int().min(1).nullable().optional(),
      closesOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      showPlacesCount: z.boolean().optional(),
      isIndexable: z.boolean().optional(),
    })
    .passthrough(),
  output: z.object({ engagementId: z.uuid() }),
  consequential: false,
  errors: labsCodes('TERMS_CHANGE_NOT_ALLOWED', 'CONFLICT'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const terms = Object.keys(input).filter((k) => TERM_KEYS.includes(k));
    if (terms.length > 0) return labsFail('TERMS_CHANGE_NOT_ALLOWED', { fields: terms });
    const e = await getEngagement(ctx.tx, input.engagementId);
    if (!e) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'engagements:write', e.labOrgId))) return labsFail('FORBIDDEN');
    const listing = await getListingForEngagement(ctx.tx, e.id);
    if (!listing) return labsFail('NOT_FOUND');
    return ctx.asWriter('labs', async (w) => {
      const patch: { description?: unknown; contractSummary?: unknown; isIndexable?: boolean; showPlacesCount?: boolean } = {};
      if (input.description !== undefined) patch.description = input.description;
      if (input.contractSummary !== undefined) patch.contractSummary = input.contractSummary;
      if (input.isIndexable !== undefined) patch.isIndexable = input.isIndexable;
      if (input.showPlacesCount !== undefined) patch.showPlacesCount = input.showPlacesCount;
      if (!(await updateListing(w, e.id, input.lockVersion, patch))) return labsFail('CONFLICT', { lockVersion: listing.lockVersion });
      await setPlacesAndClosing(w, e.id, input.placesCount, input.closesOn);
      const emitted = await ctx.emit(LabsEngagementListingRevised, { engagement_id: tid('eng', e.id), listing_id: tid('lst', listing.id) }, { aggregateId: e.id, tenantId: e.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'engagement_listing', objectId: listing.id, labOrgId: e.labOrgId, projectId: e.projectId });
      return ok({ engagementId: e.id });
    });
  },
});
