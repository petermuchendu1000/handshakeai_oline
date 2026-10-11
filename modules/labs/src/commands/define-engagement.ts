/**
 * `labs.DefineEngagement` (13 §5.1.5, §4.8 item 1; C2, C3, C9, C13, C14, C17, D-33): create or edit a draft
 * engagement and its unpublished listing. Rate at or above 17's card for the brief type, field and level (unit and
 * currency from the card); notice days at the C2 minimum for the length; sector stated; client name only for a
 * permitted lab org; proctoring only with `labs.proctored_engagements` and a scope; Protected needs categories and
 * the premium; every eligible country `eligible` in 12; wind-down billing copied from the signed SOW (R-104);
 * "pays less" computed against the predecessor (C3 label for 14). Requirement changes emit
 * `labs.engagement.requirements_changed` (R-053).
 */
import { LabsEngagementRequirementsChanged } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { canonicalJson } from '../domain/canonical';
import { MONITORING_POLICIES, RATE_UNITS, countryCodeSchema, sectorLabelSchema, slugSchema, timeZoneSchema } from '../domain/enums';
import { contractSummarySchema, defineProblems, engagementRequirementsSchema, listingDescriptionSchema, paysLessThanPredecessor } from '../domain/engagements';
import { labsCodes, labsFail } from '../domain/errors';
import { getEngagement, insertEngagement, insertListing, slugInUse, updateEngagementDraft, updateListing } from '../infra/engagements-repo';
import { getLabOrg } from '../infra/orgs-repo';
import { getProject, getWorkflowForProject } from '../infra/projects-repo';
import { signedVersionForProject } from '../infra/sow-repo';
import { getStandard } from '../infra/standards-repo';
import { GetRateCard, paySubjectSchema } from '@pantheons/contracts/pay';
import { CheckEligibility } from '@pantheons/contracts/vetting';
import { upstreamTyped } from '../queries/upstream';
import { isStaffWith, numberParam, staffCan, tid } from './_shared';

const minor = z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform((v) => BigInt(v));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const DefineEngagement = defineCommand({
  name: 'labs.DefineEngagement',
  input: z.object({
    engagementId: z.uuid().nullable().default(null),
    lockVersion: z.number().int().nonnegative().nullable().default(null),
    projectId: z.uuid(),
    title: z.string().trim().min(1).max(160),
    summary: z.string().trim().min(1).max(400),
    briefTypeCodes: z.array(z.string().regex(/^[a-z_]{2,40}$/)).min(1).max(10),
    requirements: engagementRequirementsSchema,
    standardId: z.uuid(),
    level: z.enum(['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead']).default('practitioner'),
    payLocationGroup: z.string().min(1).max(60).default('global'),
    rateMinor: minor,
    rateUnit: z.enum(RATE_UNITS),
    currency: z.string().regex(/^[A-Z]{3}$/),
    hoursPerWeekMin: z.number().int().min(1).max(80),
    hoursPerWeekMax: z.number().int().min(1).max(80),
    expectedStartOn: date,
    expectedEndOn: date,
    // The engagement's calendar: closing dates and C2 notice are counted in it (`now() at time zone time_zone`
    // in `engagements-repo`, `civilDateIn` in the renderers), and a delivery lead can still fix it here.
    timeZone: timeZoneSchema,
    noticeDays: z.number().int().min(0).max(365),
    monitoringPolicy: z.enum(MONITORING_POLICIES).default('output_only'),
    proctoringScope: z.string().trim().min(1).max(1000).nullable().default(null),
    sectorLabel: sectorLabelSchema.nullable(),
    clientNameShown: z.boolean().default(false),
    eligibleCountryCodes: z.array(countryCodeSchema).min(1).max(250),
    workAuthorisationRequired: z.boolean().default(true),
    visaSponsorshipOffered: z.boolean().default(false),
    placesCount: z.number().int().min(1).nullable().default(null),
    closesOn: date.nullable().default(null),
    isProtected: z.boolean().default(false),
    protectedCategories: z.array(z.string().regex(/^[a-z_]{2,40}$/)).max(10).default([]),
    protectedPremiumBps: z.number().int().min(1).max(10000).nullable().default(null),
    predecessorEngagementId: z.uuid().nullable().default(null),
    listing: z.object({ slug: slugSchema, description: listingDescriptionSchema, contractSummary: contractSummarySchema, isIndexable: z.boolean().default(true), showPlacesCount: z.boolean().default(true) }),
  }).refine((v) => v.hoursPerWeekMax >= v.hoursPerWeekMin && v.expectedEndOn > v.expectedStartOn, { message: 'hours and dates' }),
  output: z.object({ engagementId: z.uuid(), lockVersion: z.number().int(), paysLessThanPredecessor: z.boolean() }),
  consequential: false,
  errors: labsCodes('RATE_BELOW_PUBLISHED_METHOD', 'NOTICE_DAYS_BELOW_MINIMUM', 'SECTOR_LABEL_REQUIRED', 'CLIENT_NAME_NOT_PERMITTED', 'PROCTORING_NOT_ALLOWED', 'PROTECTED_TERMS_INCOMPLETE', 'COUNTRY_NOT_ELIGIBLE', 'TERMS_LOCKED', 'CONFLICT'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const project = await getProject(ctx.tx, input.projectId);
    if (!project) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'engagements:write', project.labOrgId))) return labsFail('FORBIDDEN');
    const standard = await getStandard(ctx.tx, input.standardId);
    if (!standard || standard.projectId !== project.id) return labsFail('NOT_FOUND', { standardId: input.standardId });
    const existing = input.engagementId ? await getEngagement(ctx.tx, input.engagementId) : null;
    if (input.engagementId && (!existing || existing.projectId !== project.id)) return labsFail('NOT_FOUND');
    if (existing && existing.status !== 'draft') return labsFail('TERMS_LOCKED', { status: existing.status });
    const org = await getLabOrg(ctx.tx, project.labOrgId);
    if (!org) return labsFail('NOT_FOUND');

    // The pay subject is the brief type (13 §4.8 item 1: "the rate card … for the brief type, field and level").
    const paySubject = paySubjectSchema.safeParse(input.briefTypeCodes[0]);
    if (!paySubject.success) return labsFail('DEPENDENCY_UNAVAILABLE', { query: 'pay.GetRateCard', cause: 'brief_type_has_no_pay_subject' });
    const cardResult = await upstreamTyped(ctx.query, ctx.tx, GetRateCard, { paySubject: paySubject.data, fieldId: input.requirements.fieldIds[0] ?? null, level: input.level, payLocationGroup: input.payLocationGroup, at: ctx.now });
    if (!cardResult.ok) return cardResult;
    if (cardResult.value === null) return labsFail('DEPENDENCY_UNAVAILABLE', { query: 'pay.GetRateCard', cause: 'no_rate_card' });
    const card = { value: { rateCardId: cardResult.value.rateCardId, rateMethodVersionId: cardResult.value.rateMethodVersionId, amountMinor: BigInt(cardResult.value.rateMinor), unit: cardResult.value.rateUnit, currency: cardResult.value.currency, protectedPremiumBps: cardResult.value.protectedPremiumBps } };
    const threshold = await numberParam(ctx, 'C2.long_engagement_threshold_days');
    if (!threshold.ok) return threshold;
    const lengthDays = Math.round((Date.parse(`${input.expectedEndOn}T00:00:00Z`) - Date.parse(`${input.expectedStartOn}T00:00:00Z`)) / 86_400_000);
    // C2's minimum notice is one of two parameters, and the engagement's own length decides which one applies
    // (`minimumNoticeDays`, 13 §4.8 item 1, D-39). Only that one is read. `C2.min_notice_days.short` has no
    // decided value yet (`docs/founder_decisions_needed.md` §4, deliberately not seeded by
    // `20261009000600_ops_seed_commitment_parameter_proposals.sql`), and reading it here regardless refused
    // EVERY engagement of every length with PLATFORM.PARAMETER_MISSING — including the long ones whose minimum
    // it does not govern. A short engagement still fails closed on it, which is the correct answer until the
    // founder sets it.
    const minimumNotice = await numberParam(ctx, lengthDays > threshold.value.value ? 'C2.min_notice_days.long' : 'C2.min_notice_days.short');
    if (!minimumNotice.ok) return minimumNotice;
    const ineligible: string[] = [];
    for (const country of [...new Set(input.eligibleCountryCodes)]) {
      const e = await upstreamTyped(ctx.query, ctx.tx, CheckEligibility, { countryCode: country, regionCode: null });
      if (!e.ok) return e;
      if (e.value.eligibility !== 'eligible') ineligible.push(country);
    }
    const flags = await ctx.flags.evaluate(['labs.proctored_engagements'] as const);
    const problems = defineProblems({
      rateMinor: input.rateMinor, rateUnit: input.rateUnit, currency: input.currency,
      card: { rateCardId: card.value.rateCardId, rateMethodVersionId: card.value.rateMethodVersionId, amountMinor: card.value.amountMinor, unit: card.value.unit, currency: card.value.currency, protectedPremiumBps: card.value.protectedPremiumBps ?? null },
      noticeDays: input.noticeDays, minimumNoticeDays: minimumNotice.value.value,
      sectorLabel: input.sectorLabel, clientNameShown: input.clientNameShown, orgDisclosure: org.clientNameDisclosure, orgHasPermissionFile: org.disclosurePermissionFileId !== null,
      monitoringPolicy: input.monitoringPolicy, proctoringScope: input.proctoringScope, proctoredFlagOn: flags['labs.proctored_engagements'] === true,
      isProtected: input.isProtected, protectedCategories: input.protectedCategories, protectedPremiumBps: input.protectedPremiumBps, ineligibleCountries: ineligible,
    });
    if (problems.length > 0) return labsFail(problems[0] as (typeof problems)[number], { problems, ineligibleCountries: ineligible, minimumRateMinor: card.value.amountMinor.toString() });
    const predecessor = input.predecessorEngagementId ? await getEngagement(ctx.tx, input.predecessorEngagementId) : null;
    if (input.predecessorEngagementId && (!predecessor || predecessor.labOrgId !== project.labOrgId)) return labsFail('NOT_FOUND', { predecessorEngagementId: input.predecessorEngagementId });
    const paysLess = paysLessThanPredecessor(input.rateMinor, input.rateUnit, input.currency, predecessor);
    const signed = await signedVersionForProject(ctx.tx, project.id);
    const workflow = await getWorkflowForProject(ctx.tx, project.id);
    const write = {
      labOrgId: project.labOrgId, projectId: project.id, title: input.title, summary: input.summary, briefTypeCodes: input.briefTypeCodes, requirements: input.requirements,
      standardId: standard.id, workflowId: workflow?.id ?? null, rateCardId: card.value.rateCardId, rateMethodVersionId: card.value.rateMethodVersionId, rateMinor: input.rateMinor,
      rateUnit: input.rateUnit, currency: input.currency, hoursPerWeekMin: input.hoursPerWeekMin, hoursPerWeekMax: input.hoursPerWeekMax, expectedLengthDays: lengthDays,
      expectedStartOn: input.expectedStartOn, expectedEndOn: input.expectedEndOn, timeZone: input.timeZone, noticeDays: input.noticeDays, monitoringPolicy: input.monitoringPolicy,
      proctoringScope: input.monitoringPolicy === 'proctored_disclosed' ? input.proctoringScope : null, sectorLabel: input.sectorLabel as string, clientNameShown: input.clientNameShown,
      eligibleCountryCodes: [...new Set(input.eligibleCountryCodes)], workAuthorisationRequired: input.workAuthorisationRequired, visaSponsorshipOffered: input.visaSponsorshipOffered,
      placesCount: input.placesCount, closesOn: input.closesOn, isProtected: input.isProtected, protectedCategories: input.protectedCategories,
      protectedPremiumBps: input.isProtected ? input.protectedPremiumBps : null, predecessorEngagementId: input.predecessorEngagementId, paysLessThanPredecessor: paysLess,
      windDownBilling: signed?.terms.wind_down_billing ?? 'absorbed',
    };
    return ctx.asWriter('labs', async (w) => {
      if (await slugInUse(w, input.listing.slug, existing?.id ?? null)) return labsFail('CONFLICT', { slug: input.listing.slug });
      let engagementId: string;
      let lockVersion: number;
      if (existing) {
        const v = await updateEngagementDraft(w, existing.id, input.lockVersion ?? existing.lockVersion, write);
        if (v === null) return labsFail('CONFLICT', { lockVersion: existing.lockVersion });
        engagementId = existing.id;
        lockVersion = v;
        await updateListing(w, existing.id, null, { slug: input.listing.slug, description: input.listing.description, contractSummary: input.listing.contractSummary, isIndexable: input.listing.isIndexable, showPlacesCount: input.listing.showPlacesCount });
        if (canonicalJson(existing.requirements) !== canonicalJson(input.requirements)) {
          const changed = await ctx.emit(LabsEngagementRequirementsChanged, { engagement_id: tid('eng', engagementId), requirement_version_no: lockVersion }, { aggregateId: engagementId, tenantId: project.labOrgId });
          if (!changed.ok) return changed;
        }
      } else {
        engagementId = await insertEngagement(w, write);
        lockVersion = 0;
        await insertListing(w, { labOrgId: project.labOrgId, engagementId, slug: input.listing.slug, description: input.listing.description, contractSummary: input.listing.contractSummary, isIndexable: input.listing.isIndexable, showPlacesCount: input.listing.showPlacesCount });
      }
      await ctx.recordAudit({ action: existing ? 'edit' : 'create', objectType: 'engagement', objectId: engagementId, labOrgId: project.labOrgId, projectId: project.id, details: { pays_less_than_predecessor: paysLess } });
      return ok({ engagementId, lockVersion, paysLessThanPredecessor: paysLess });
    });
  },
});
