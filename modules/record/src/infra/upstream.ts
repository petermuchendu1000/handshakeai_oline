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
 * 11's own descriptor (it is on 11's §5.2 now). The local copy it replaces read the three fields 19 uses and left
 * out `recordRef` — the `prc_…` reference 11 publishes precisely so a caller that may not show a name renders the
 * Record reference instead (PRF-6, C15). Nothing else differed: no read of 19's drifted on this one.
 */
export { GetRecordHolder as ProfileGetRecordHolder } from '@pantheons/contracts/profile';

/**
 * 10's own descriptors, imported rather than restated.
 *
 * `ListDeclaredConflicts`: 10 answers `declarationId`, `subjectType`, `subjectLabOrgId` and `declaredAt` besides
 * the three fields 19 reads, and types `kind` as an enum rather than a string; every field 19 reads was already
 * right, so no decider or signer check was wrong. 10's input is a choice of question — `userId` asks what this
 * person declared, a subject asks who declared about them — and 19 asks the first, which is what its three call
 * sites want (the decider's or signer's own declarations).
 *
 * `ListStaffWithRole`: 10 also answers `staffMemberId`. 19 reads `userId` and `fieldIds` only.
 */
export { ListDeclaredConflicts as IamListDeclaredConflicts, ListStaffWithRole as IamListStaffWithRole } from '@pantheons/contracts/iam';

/**
 * 18's own descriptor. The local copy typed `scope` as a free string where 18 answers an enum, and left out
 * `kind`, `inFlightPolicy`, `effectiveFrom` and `reviewOn`. 19 reads `scope` against `'account'` and `'referee'`,
 * both of which 18's enum carries, so neither the promotion deferral (D-04) nor the signer check was reading a
 * value 18 never sends — the string type just meant a typo in either of those comparisons would not have been a
 * build break. It is one now.
 */
export { GetActiveRestrictions as StandingGetActiveRestrictions } from '@pantheons/contracts/standing';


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

/**
 * 17's own descriptor. This is the worst drift of 19's set: the local copy declared a flat
 * `{ rateMethodVersionId, versionNo, effectiveFrom, steps[] }`, and 17 answers
 * `{ method: { rateMethodVersionId, versionNo, effectiveFromAt, …, cards[] } | null, schedule, rails }`. Not one
 * key matched, so `sheet.value.steps` was `undefined` behind a non-optional array type and every consumer either
 * read a silent `undefined` or **threw** — `GetLevelLadder` and `GetLevelProgress` call `.find` on it, so the
 * level ladder (E-31, M-10) was a 500 whenever 17's query was registered, and `PublishLevelCriteria` refused every
 * level with a pay step because `undefined !== row.pay_rate_method_version_id`.
 *
 * Two things 19 needs are genuinely not on 17's surface and are reported as gaps: a **step key** per level (19's
 * `level_criteria_versions.pay_step_key` is checked against it) and a **label** for the ladder's `payStep` (19
 * states 17's text and never computes an amount, 19 §4.11). 17's cards carry `level`, so the coverage check and
 * the publish guard now match on the level.
 */
export { GetPublicPaySheet as PayGetPublicPaySheet } from '@pantheons/contracts/pay';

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
 * 14's own descriptor, for `staffing.panel_membership.admitted` (the payload carries only `panel_id`). 14 publishes
 * it now and it matches the local copy field for field — the one descriptor of 19's six that had not drifted at
 * all. Imported so 14's next change to it breaks the build here instead of dead-lettering the event.
 */
export { GetPanelField as StaffingGetPanelField } from '@pantheons/contracts/staffing';
