/**
 * Engagement reads (13 §5.2, §4.8, §4.10; E-17, E-23, E-25, L-04, A-07, A-08, M-04, M-05). Terms with the client
 * name only when the lab org is `permitted` and the engagement shows it (C13); public listings from the
 * `labs.public_engagement_facts` view (live and closed listings only, no tenant ids beyond what M-05 prints);
 * notices per audience: the practitioner sees their own acknowledgement, the lab and staff see aggregated,
 * small-n-suppressed acknowledgement counts (X10).
 */
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import { GetEngagementListing, GetEngagementTerms, GetPublicEngagementFacts, ListEngagementListings, ListEngagementNotices } from '@pantheons/contracts/labs';
import { labsFail } from '../domain/errors';
import { engagementRequirementsSchema, listingBadges, listingVariant, REQUIREMENTS_SCHEMA_VERSION } from '../domain/engagements';
import { suppressSmallN } from '../domain/notices';
import { getLabOrg } from '../infra/orgs-repo';
import { ackCounts, getEngagement, getListingForEngagement, getPublicApplyFacts, getPublicListingBySlug, listNotices, listPublicListings, ownAcknowledgements, type PublicListingRow } from '../infra/engagements-repo';
import { getStandard, getStandardVersion } from '../infra/standards-repo';
import { getProject, getWorkflow, getWorkflowForProject, listWorkflowVersions } from '../infra/projects-repo';
import { sqlOf } from '../infra/sql';
import { isLabOrStaff, isPractitioner, isSystemActor } from '../commands/_shared';
import { civilDateIn, tenantAccess } from './_access';

async function isEngagedOn(ctx: QueryContext, engagementId: string): Promise<boolean> {
  const rows = await sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.is_engaged_on(${engagementId}) as ok`;
  return rows[0]?.ok === true;
}

async function numberOr(ctx: QueryContext, key: string, fallback: number): Promise<number> {
  const p = await ctx.getParameter<unknown>(key, ctx.now);
  return p.ok && typeof p.value.value === 'number' ? p.value.value : fallback;
}

export const getEngagementTerms = defineQuery(GetEngagementTerms, {
  authorize: (a) => isLabOrStaff(a) || isPractitioner(a) || isSystemActor(a),
  handler: async (ctx, input) => {
    const e = await getEngagement(ctx.tx, input.engagementId);
    if (!e) return labsFail('NOT_FOUND');
    const access = await tenantAccess(ctx, e.labOrgId, e.projectId, { lab: 'projects:read', staff: 'projects:read', practitioner: true });
    if (!access.ok) return access;
    const listing = await getListingForEngagement(ctx.tx, e.id);
    const engaged = access.value === 'practitioner' ? await isEngagedOn(ctx, e.id) : false;
    if (access.value === 'practitioner' && !engaged && !(listing && (listing.status === 'live' || listing.status === 'closed'))) return labsFail('NOT_FOUND');
    if (access.value === 'lab' && e.status === 'draft') return labsFail('NOT_FOUND');
    const org = await getLabOrg(ctx.tx, e.labOrgId);
    const project = await getProject(ctx.tx, e.projectId);
    const standard = await getStandard(ctx.tx, e.standardId);
    const live = standard?.liveVersionId ? await getStandardVersion(ctx.tx, standard.liveVersionId) : null;
    const workflow = e.workflowId ? await getWorkflow(ctx.tx, e.workflowId) : await getWorkflowForProject(ctx.tx, e.projectId);
    const activeVersion = workflow?.activeVersionId ? (await listWorkflowVersions(ctx.tx, workflow.id)).find((v) => v.id === workflow.activeVersionId) ?? null : null;
    const disclosure = org?.clientNameDisclosure ?? 'withheld';
    // The field of record is the head of `requirements.fieldIds`: `DefineEngagement` resolves the rate card with
    // exactly that id (13 §4.8 item 1), so panelling on anything else would staff a field the terms were not
    // priced for. The tail are the sub-fields. Both are read through the stored shape, never guessed.
    const requirements = engagementRequirementsSchema.safeParse(e.requirements);
    const fieldIds = requirements.success ? requirements.data.fieldIds : [];
    const listingOnly = access.value === 'practitioner' && !engaged;
    return ok({
      engagementId: e.id, labOrgId: e.labOrgId, projectId: e.projectId, title: e.title, summary: e.summary, status: e.status, briefTypeCodes: e.briefTypeCodes,
      requirements: requirements.success ? requirements.data : { fieldIds: [], credentials: [], minYearsInPractice: null, currentPracticeRequired: false, languages: [] },
      requirementsSchemaVersion: REQUIREMENTS_SCHEMA_VERSION,
      fieldId: fieldIds[0] ?? null, subFieldIds: fieldIds.slice(1),
      securityTier: project?.securityTier ?? null,
      engagementLeadStaffId: project?.deliveryLeadStaffUserId ?? null,
      standardVersionId: standard?.liveVersionId ?? null,
      rateMinor: e.rateMinor.toString(), rateUnit: e.rateUnit, currency: e.currency, rateCardId: e.rateCardId, rateMethodVersionId: e.rateMethodVersionId,
      hoursPerWeekMin: e.hoursPerWeekMin, hoursPerWeekMax: e.hoursPerWeekMax,
      expectedLengthDays: e.expectedLengthDays, expectedStartOn: e.expectedStartOn, expectedEndOn: e.expectedEndOn, timeZone: e.timeZone, noticeDays: e.noticeDays, monitoringPolicy: e.monitoringPolicy,
      proctoringScope: e.proctoringScope, sectorLabel: e.sectorLabel,
      clientName: e.clientNameShown && disclosure === 'permitted' ? (org?.publicDisplayName ?? null) : null,
      clientNameDisclosure: disclosure,
      eligibleCountryCodes: e.eligibleCountryCodes, workAuthorisationRequired: e.workAuthorisationRequired, visaSponsorshipOffered: e.visaSponsorshipOffered, isProtected: e.isProtected,
      protectedCategories: e.protectedCategories, protectedPremiumBps: e.protectedPremiumBps, paysLessThanPredecessor: e.paysLessThanPredecessor, predecessorEngagementId: e.predecessorEngagementId,
      windDownBilling: e.windDownBilling,
      standard: { standardId: e.standardId, title: standard?.title ?? '', liveVersionLabel: live?.versionLabel ?? null },
      reviewSampleRateBps: activeVersion?.sampleRateBps ?? null,
      // D-70 is a *listing display* choice: a lab may decline to print the number of places publicly. It is not a
      // secret from the system that enforces the cap, so 14's offer composer, the tenant, staff and a practitioner
      // already on the engagement read the real count, and only a caller reading because the listing is live or
      // closed sees the listing's own answer. The flag says which case a null is, so "the lab stated no cap" is
      // never confused with "the lab withheld it from the listing" — the first must refuse an offer, the second
      // must not.
      placesCount: listingOnly && listing !== null && !listing.showPlacesCount ? null : e.placesCount,
      placesCountWithheldFromListing: listing !== null && !listing.showPlacesCount,
      closesOn: e.closesOn, openedAt: e.openedAt, closedAt: e.closedAt, lockVersion: e.lockVersion,
      listing: listing ? { listingId: listing.id, slug: listing.slug, status: listing.status, lockVersion: listing.lockVersion } : null,
    });
  },
});

/**
 * The apply gate of a public engagement, by engagement id (13 §5.2; E-01, M-05).
 *
 * **No `authorize`, exactly as `ListEngagementListings` and `GetEngagementListing` have none.** 13 §8 ticks
 * anonymous for those two and dashes it for `GetEngagementTerms`, and this query answers the same public read
 * model they do, so its audience is theirs. It is the narrower surface that `vetting.StartApplicationIntent`
 * needed: that command is anonymous by 12 §5.1 and §6.1, it was calling `GetEngagementTerms`, and the kernel runs
 * a callee with the caller's actor, so every E-01 apply refused with `LABS.UNAUTHENTICATED` and the seeded Apply
 * path died at step 11. Widening the terms guard was not the cure — the terms require `labOrgId`, `projectId`,
 * `rateCardId` and `rateMethodVersionId`, and the `anon` role has no select on any of them
 * (`…410200_labs_create_engagements.sql:437`), so an admitted anonymous caller would have met
 * `permission denied for table engagements` instead.
 *
 * Rows come from `labs.public_engagement_facts`, whose `listing_status in ('live','closed')` barrier is the
 * disclosure rule: an engagement with no live or closed listing answers `null` and never a refusal, so 12 learns
 * "not applyable" without learning whether the id exists.
 */
export const getPublicEngagementFacts = defineQuery(GetPublicEngagementFacts, {
  handler: async (ctx, input) => {
    const r = await getPublicApplyFacts(ctx.tx, input.engagementId);
    if (!r || (r.listingStatus !== 'live' && r.listingStatus !== 'closed')) return ok({ facts: null });
    return ok({
      facts: {
        engagementId: r.engagementId, listingStatus: r.listingStatus, engagementStatus: r.engagementStatus, title: r.title,
        closesOn: r.closesOn, closedAt: r.closedAt, workAuthorisationRequired: r.workAuthorisationRequired,
      },
    });
  },
});

function card(r: PublicListingRow, today: string, newDays: number, closingSoonDays: number) {
  const badges = listingBadges({ publishedOn: r.publishedAt ? r.publishedAt.slice(0, 10) : null, closesOn: r.closesOn, today, newDays, closingSoonDays });
  return {
    engagementId: r.engagementId, slug: r.slug, listingStatus: r.listingStatus, title: r.title, summary: r.summary, briefTypeCodes: r.briefTypeCodes, rateMinor: r.rateMinor.toString(),
    rateUnit: r.rateUnit, currency: r.currency, hoursPerWeekMin: r.hoursPerWeekMin, hoursPerWeekMax: r.hoursPerWeekMax, expectedLengthDays: r.expectedLengthDays, noticeDays: r.noticeDays,
    monitoringPolicy: r.monitoringPolicy, proctoringScope: r.proctoringScope, sectorLabel: r.sectorLabel, clientName: r.clientDisplayName, eligibleCountryCodes: r.eligibleCountryCodes,
    isProtected: r.isProtected, placesCount: r.placesCount, closesOn: r.closesOn, publishedAt: r.publishedAt, closedAt: r.closedAt,
    isNew: badges.isNew, closingSoon: badges.closingSoon,
    // [decided in build: the public view carries no pause state, so `paused_by_client` is never shown to the
    // public; PauseProject closes open engagements with close reason `client_paused` instead.]
    variant: listingVariant({ listingStatus: r.listingStatus, showPlacesCount: r.placesCount !== null, closingSoon: badges.closingSoon, projectPaused: false }),
  };
}

export const listEngagementListings = defineQuery(ListEngagementListings, {
  handler: async (ctx, input) => {
    const newDays = await numberOr(ctx, 'labs.listing_new_days', 7);
    const soonDays = await numberOr(ctx, 'labs.listing_closing_soon_days', 5);
    const q = input.q?.trim().toLowerCase() ?? '';
    const rows = (await listPublicListings(ctx.tx, input.includeClosed, 500))
      .filter((r) => !input.briefType || r.briefTypeCodes.includes(input.briefType))
      .filter((r) => !input.country || r.eligibleCountryCodes.includes(input.country))
      .filter((r) => q === '' || r.title.toLowerCase().includes(q) || r.summary.toLowerCase().includes(q))
      .slice(0, input.limit);
    return ok({ listings: rows.map((r) => card(r, civilDateIn(ctx.now, r.timeZone), newDays, soonDays)) });
  },
});

export const getEngagementListing = defineQuery(GetEngagementListing, {
  handler: async (ctx, input) => {
    const r = await getPublicListingBySlug(ctx.tx, input.slug);
    if (!r || (r.listingStatus !== 'live' && r.listingStatus !== 'closed')) return labsFail('NOT_FOUND');
    const newDays = await numberOr(ctx, 'labs.listing_new_days', 7);
    const soonDays = await numberOr(ctx, 'labs.listing_closing_soon_days', 5);
    const similar = (await listPublicListings(ctx.tx, false, 200))
      .filter((x) => x.engagementId !== r.engagementId && x.briefTypeCodes.some((b) => r.briefTypeCodes.includes(b)))
      .slice(0, 3)
      .map((x) => card(x, civilDateIn(ctx.now, x.timeZone), newDays, soonDays));
    return ok({
      listing: {
        ...card(r, civilDateIn(ctx.now, r.timeZone), newDays, soonDays),
        description: r.description, contractSummary: r.contractSummary, isIndexable: r.isIndexable, expectedStartOn: r.expectedStartOn, expectedEndOn: r.expectedEndOn,
        workAuthorisationRequired: r.workAuthorisationRequired, visaSponsorshipOffered: r.visaSponsorshipOffered, protectedCategories: r.protectedCategories,
      },
      similar,
    });
  },
});

export const listEngagementNotices = defineQuery(ListEngagementNotices, {
  authorize: (a) => isLabOrStaff(a) || isPractitioner(a),
  handler: async (ctx, input) => {
    const e = await getEngagement(ctx.tx, input.engagementId);
    if (!e) return labsFail('NOT_FOUND');
    const access = await tenantAccess(ctx, e.labOrgId, e.projectId, { lab: 'projects:read', staff: 'projects:read', practitioner: true });
    if (!access.ok) return access;
    const audience = access.value === 'practitioner' ? 'practitioner' : access.value === 'lab' ? 'lab' : 'staff';
    if (audience === 'practitioner' && !(await isEngagedOn(ctx, e.id))) return labsFail('NOT_FOUND');
    const notices = await listNotices(ctx.tx, e.id);
    const ids = notices.map((n) => n.id);
    const own = audience === 'practitioner' ? await ownAcknowledgements(ctx.tx, ids) : new Map<string, string>();
    const counts = audience === 'practitioner' ? new Map<string, number>() : await ackCounts(ctx.tx, ids);
    return ok({
      audience,
      notices: notices.map((n) => ({
        noticeId: n.id, noticeType: n.noticeType, title: n.title, whatChanges: n.whatChanges, why: n.why, options: n.options, effectiveAt: n.effectiveAt, noticeGivenDays: n.noticeGivenDays,
        requiresAcknowledgement: n.requiresAcknowledgement, previousRateMinor: n.previousRateMinor?.toString() ?? null, newRateMinor: n.newRateMinor?.toString() ?? null,
        previousEndOn: n.previousEndOn, newEndOn: n.newEndOn, authorRoleLabel: n.authorRoleLabel, issuedAt: n.issuedAt, status: n.status, withdrawnAt: n.withdrawnAt,
        withdrawalReason: n.withdrawalReason, standardReleaseId: n.standardReleaseId,
        acknowledgedAt: own.get(n.id) ?? null,
        acknowledgementCount: audience === 'practitioner' ? null : suppressSmallN(counts.get(n.id) ?? 0),
        recipientCount: audience === 'practitioner' ? null : suppressSmallN(n.recipientCount),
      })),
      // 14's ending notices for the viewer are read by E-25 from `staffing.GetEndingNotice` (14 owns them).
      endingNotices: [],
    });
  },
});
