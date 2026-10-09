/**
 * Queries 19 calls in other modules (19 §8, the `*` queries of 35 R-070). `@pantheons/contracts/<schema>` names
 * them but has no typed descriptors yet (37 §18), so 19 declares the descriptor it calls here, as IAM does for
 * `comms.RenderAuthEmail`. The owning module registers the implementation; until it does, a call returns
 * `<MODULE>.QUERY_NOT_REGISTERED` and 19 fails closed (an entry never finalises with partial facts, 19 §4.1 item 6).
 * Field shapes are the documents' (19 §4.1 item 4, §4.7 item 1, §4.8 item 3); report drift to the owner.
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const measured = z.object({ value: z.number().nullable(), n: z.number().int().nonnegative(), asOf: z.string().nullable() });

/** 14: role, field, engagement, dates and end kind for finalisation (14 §5.2). */
export const StaffingGetPlacementSummary = queryDescriptor({
  name: 'staffing.GetPlacementSummary',
  input: z.object({ placementId: uuid }),
  output: z.object({
    placementId: uuid,
    practitionerId: uuid,
    engagementId: uuid,
    labOrgId: uuid,
    fieldId: uuid,
    role: z.enum(['practitioner', 'referee', 'standards_author', 'panel_lead']),
    status: z.string(),
    startedOn: date.nullable(),
    endedOn: date.nullable(),
    endKind: z.string().nullable(),
    noticeDaysGiven: z.number().int().nonnegative().nullable(),
    upheldAfterReview: z.boolean().default(false),
  }),
});

/** 13: sector, Standard version labels and the lab's client-name disclosure (13 §5.2, 35 R-159). */
export const LabsGetEngagementTerms = queryDescriptor({
  name: 'labs.GetEngagementTerms',
  input: z.object({ engagementId: uuid }),
  output: z.object({
    engagementId: uuid,
    labOrgId: uuid,
    sectorLabel: z.string().min(1),
    standardVersionLabels: z.array(z.string()),
    clientNameDisclosure: z.enum(['permitted', 'not_permitted']),
    /** Names the description lint refuses without named credit; never rendered by 19. */
    clientNames: z.array(z.string()),
    fieldLabel: z.string().nullable().default(null),
  }),
});

/** 15: hours and accepted briefs for one practitioner on one engagement (15 §5.2 GetEngagementTimeStats). */
export const WorkGetEngagementTimeStats = queryDescriptor({
  name: 'work.GetEngagementTimeStats',
  input: z.object({ engagementId: uuid, practitionerId: uuid }),
  output: z.object({ briefsAccepted: z.number().int().nonnegative(), hoursLogged: z.number().nonnegative().nullable(), asOf: z.string() }),
});

/** 15: completed training modules (15 §5.2 ListCompletedTraining). */
export const WorkListCompletedTraining = queryDescriptor({
  name: 'work.ListCompletedTraining',
  input: z.object({ practitionerId: uuid, fieldId: uuid.optional() }),
  output: z.array(z.object({ trainingKey: z.string(), completedOn: date })),
});

/** 16: decisive review counts, agreement with n and challenge outcomes per engagement (16 §5.2). */
export const QualityGetRecordReviewFacts = queryDescriptor({
  name: 'quality.GetRecordReviewFacts',
  /** `excludeReviewIds`: an appeal remedy `remove_review_from_record` re-derives facts without the named review (19 §4.5 item 2). */
  input: z.object({ practitionerId: uuid, engagementId: uuid, excludeReviewIds: z.array(uuid).optional() }),
  output: z.object({
    reviewN: z.number().int().nonnegative(),
    agreementBps: z.number().int().min(0).max(10000).nullable(),
    challengesUpheld: z.number().int().nonnegative(),
    challengesReversed: z.number().int().nonnegative(),
    openChallenges: z.number().int().nonnegative(),
    asOf: z.string(),
  }),
});

/** 16: level-criteria facts per practitioner and field (16 §5.2, 35 R-141). */
export const QualityGetLevelCriteriaFacts = queryDescriptor({
  name: 'quality.GetLevelCriteriaFacts',
  input: z.object({ practitionerId: uuid, fieldId: uuid, window: z.string() }),
  output: z.object({ acceptedBriefs: measured, refereeAgreementBps: measured, calibrationPassed: measured }),
});

/** 12: the qualification result behind a Record entry (12 §5.2). */
export const VettingGetQualificationResult = queryDescriptor({
  name: 'vetting.GetQualificationResult',
  input: z.object({ qualificationResultId: uuid }),
  output: z.object({
    qualificationResultId: uuid,
    practitionerId: uuid,
    outcome: z.string(),
    qualificationLabel: z.string(),
    bandLabel: z.string().nullable(),
    fieldId: uuid.nullable(),
    issuedOn: date,
  }),
});

/** 11: verified credentials for the Record (11 §5.2, 35 R-068). */
export const ProfileListRecordCredentials = queryDescriptor({
  name: 'profile.ListRecordCredentials',
  input: z.object({ practitionerId: uuid }),
  output: z.array(
    z.object({
      credentialId: uuid,
      typeLabel: z.string(),
      issuerLabel: z.string().nullable(),
      method: z.string(),
      verifiedOn: date.nullable(),
      status: z.enum(['verified', 'expired']),
      expiredOn: date.nullable(),
      fieldId: uuid.nullable(),
    }),
  ),
});

/** 11: published fields with parents (11 §5.2 GetTaxonomy). */
export const ProfileGetTaxonomy = queryDescriptor({
  name: 'profile.GetTaxonomy',
  input: z.object({}),
  output: z.object({ fields: z.array(z.object({ fieldId: uuid, label: z.string(), parentFieldId: uuid.nullable() })) }),
});

/**
 * 11: the holder's verified name (D-69 professional name if set) and user id, for the masthead and signed payloads.
 * Not on 11's §5.2 yet [decided in build; reported]: without it the masthead shows the Record ID and payloads carry
 * `holder_name: null`.
 */
export const ProfileGetRecordHolder = queryDescriptor({
  name: 'profile.GetRecordHolder',
  input: z.object({ practitionerIds: z.array(uuid).min(1).max(200) }),
  output: z.array(z.object({ practitionerId: uuid, userId: uuid, verifiedName: z.string().nullable() })),
});

/** 10: declared conflicts (10 §5.2 ListDeclaredConflicts, kinds only). */
export const IamListDeclaredConflicts = queryDescriptor({
  name: 'iam.ListDeclaredConflicts',
  input: z.object({ userId: uuid }),
  output: z.array(z.object({ subjectUserId: uuid.nullable(), subjectPractitionerId: uuid.nullable(), kind: z.string() })),
});

/** 10: staff holding a role with field scope (deciders and letter assigners on A-12). */
export const IamListStaffWithRole = queryDescriptor({
  name: 'iam.ListStaffWithRole',
  input: z.object({ role: z.string(), fieldId: uuid.optional() }),
  output: z.array(z.object({ userId: uuid, fieldIds: z.array(uuid) })),
});

/** 14: referral pairs (14 §5.2 ListReferralLinks). */
export const StaffingListReferralLinks = queryDescriptor({
  name: 'staffing.ListReferralLinks',
  input: z.object({ practitionerId: uuid }),
  output: z.array(z.object({ referrerPractitionerId: uuid, inviteePractitionerId: uuid, status: z.string() })),
});

/** 14: aggregated lab directory views (14 §5.2 CountDirectoryViews, D-19). */
export const StaffingCountDirectoryViews = queryDescriptor({
  name: 'staffing.CountDirectoryViews',
  input: z.object({ practitionerId: uuid, period: z.enum(['month']) }),
  output: z.object({ labCount: z.number().int().nonnegative() }),
});

/** 18: active restrictions (18 §5.2 GetActiveRestrictions). */
export const StandingGetActiveRestrictions = queryDescriptor({
  name: 'standing.GetActiveRestrictions',
  input: z.object({ practitionerId: uuid }),
  output: z.array(z.object({ restrictionId: uuid, scope: z.string(), engagementId: uuid.nullable(), fieldId: uuid.nullable() })),
});

/** 18: a Decision Record card (18 §5.2 GetDecisionRecord) to validate authorising DRs. */
export const StandingGetDecisionRecord = queryDescriptor({
  name: 'standing.GetDecisionRecord',
  input: z.object({ decisionRecordId: uuid }),
  output: z.object({
    decisionRecordId: uuid,
    action: z.string(),
    subjectPractitionerId: uuid.nullable(),
    isPublished: z.boolean(),
  }),
});

/** 18: the remedies of a decided appeal addressed to a module (18 §4.5; the event carries only `appeal_id`). */
export const StandingListAppealRemedies = queryDescriptor({
  name: 'standing.ListAppealRemedies',
  input: z.object({ appealId: uuid, module: z.literal('record') }),
  output: z.array(
    z.object({
      remedyId: uuid,
      appealDecisionDrId: uuid,
      practitionerId: uuid,
      effectType: z.enum(['restore_level', 'level_change', 'restore_record_entry', 'remove_review_from_record']),
      direction: z.enum(['confirmed_effect', 'overturned']).nullable(),
      fieldId: uuid.nullable(),
      levelCode: z.string().nullable(),
      targetType: z.string().nullable(),
      targetId: uuid.nullable(),
      excludedReviewId: uuid.nullable(),
    }),
  ),
});

/** 18: the review route for a declined promotion on E-38 (18 §5.2 GetReviewableDecision). */
export const StandingGetReviewableDecision = queryDescriptor({
  name: 'standing.GetReviewableDecision',
  input: z.object({ decisionRecordId: uuid }),
  output: z.object({ reviewRoute: z.string().nullable(), appealOpen: z.boolean(), href: z.string().nullable() }),
});

/** 17: published pay steps by field and level (17 §5.2 GetPublicPaySheet). Amounts are 17's text, never computed here. */
export const PayGetPublicPaySheet = queryDescriptor({
  name: 'pay.GetPublicPaySheet',
  input: z.object({ fieldId: uuid.optional() }),
  output: z.object({
    rateMethodVersionId: uuid,
    versionNo: z.number().int().positive(),
    effectiveFrom: z.string(),
    steps: z.array(z.object({ levelCode: z.string(), fieldId: uuid.nullable(), stepKey: z.string(), label: z.string() })),
  }),
});
