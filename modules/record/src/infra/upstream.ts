/**
 * Queries 19 calls in other modules (19 §8, the `*` queries of 35 R-070). `@pantheons/contracts/<schema>` names
 * them but has no typed descriptors yet (37 §18), so 19 declares the descriptor it calls here, as IAM does for
 * `comms.RenderAuthEmail`. The owning module registers the implementation; until it does, a call returns
 * `<MODULE>.QUERY_NOT_REGISTERED` and 19 fails closed (an entry never finalises with partial facts, 19 §4.1 item 6).
 * Field shapes are the documents' (19 §4.1 item 4, §4.7 item 1, §4.8 item 3); report drift to the owner.
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

// Published by their owners in @pantheons/contracts (typed descriptors); 19 calls these exactly as declared there.
export { GetLevelCriteriaFacts as QualityGetLevelCriteriaFacts, GetRecordReviewFacts as QualityGetRecordReviewFacts } from '@pantheons/contracts/quality';
export { GetDecisionRecord as StandingGetDecisionRecord } from '@pantheons/contracts/standing';
export { GetQualificationResult as VettingGetQualificationResult } from '@pantheons/contracts/vetting';
export { ListCompletedTraining as WorkListCompletedTraining, GetPractitionerEngagementTimeStats as WorkGetPractitionerEngagementTimeStats } from '@pantheons/contracts/work';

const uuid = z.uuid();


/** 13: sector, Standard version labels and the lab's client-name disclosure (13 §5.2, 35 R-159). */
/**
 * 13's own contract, imported rather than restated. The local copy it replaces drifted in four ways, and the first
 * was silent and serious: `clientNameDisclosure` was declared as `permitted | not_permitted` while 13 answers
 * `withheld | after_contract | permitted` (13 §2.2 CLIENT_NAME_DISCLOSURES), so for the two commonest values the
 * output parse failed and every description proposal and entry finalisation on that engagement read 13 as
 * unavailable (C15/C20: named credit is permitted only when the client has permitted it). It also invented
 * `labOrgId`, `standardVersionLabels` and `fieldLabel`, none of which 13 answers; `_ops/descriptions.ts` now
 * derives those from what 13 and 11 do publish.
 */
export { GetEngagementTerms as LabsGetEngagementTerms, GetProject as LabsGetProject } from '@pantheons/contracts/labs';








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



/** 18: active restrictions (18 §5.2 GetActiveRestrictions). */
export const StandingGetActiveRestrictions = queryDescriptor({
  name: 'standing.GetActiveRestrictions',
  input: z.object({ practitionerId: uuid }),
  output: z.array(z.object({ restrictionId: uuid, scope: z.string(), engagementId: uuid.nullable(), fieldId: uuid.nullable() })),
});


/**
 * 18: one remedy addressed to 19, for `standing.remedy.retry_requested` (whose payload has no DR or params). Not on
 * 18's §5.2 surface yet [decided in build; reported]: without it a retry dead-letters and 18 marks the remedy failed.
 */
export const StandingGetRemedy = queryDescriptor({
  name: 'standing.GetRemedy',
  input: z.object({ remedyId: uuid }),
  output: z.object({
    remedyId: uuid,
    appealDecisionDrId: uuid,
    practitionerId: uuid,
    effectType: z.string(),
    targetType: z.string().nullable(),
    targetId: uuid.nullable(),
    params: z.record(z.string(), z.unknown()).nullable(),
  }).nullable(),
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

/** Owners' published descriptors (14, 11): consumed as they are. */
export {
  GetPlacementSummary as StaffingGetPlacementSummary,
  ListReferralLinks as StaffingListReferralLinks,
  CountDirectoryViews as StaffingCountDirectoryViews,
} from '@pantheons/contracts/staffing';
export { GetTaxonomy as ProfileGetTaxonomy, ListRecordCredentials as ProfileListRecordCredentials } from '@pantheons/contracts/profile';
/**
 * E-38's review route for a declined promotion comes from 18's own `GetReviewableDecision`
 * (`@pantheons/contracts/standing`), which answers `{ reviewRoute: { type, slaCode } | null, openAppeal, … } | null`.
 * The local restatement that used to sit here declared a flat `appealOpen: boolean` that the owner's output has no
 * field for, so an open appeal would have read as none; nothing consumed it, and it is deleted rather than kept.
 */

/**
 * 14: the field of a panel, for `staffing.panel_membership.admitted` (the payload carries only `panel_id`). Not on
 * 14's surface yet [decided in build; reported]: without it the event dead-letters and the nightly evaluation
 * leaves the member without a level until 14 answers.
 */
export const StaffingGetPanelField = queryDescriptor({
  name: 'staffing.GetPanelField',
  input: z.object({ panelId: uuid }),
  output: z.object({ panelId: uuid, fieldId: uuid }),
});
