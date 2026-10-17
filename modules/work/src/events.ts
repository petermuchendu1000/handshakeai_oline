/**
 * The events Work emits. Straight re-exports of `@pantheons/contracts/work` — no local widening.
 *
 * [was decided in build, now closed] This file used to re-declare ten of Work's events with `engagement_id`,
 * `placement_id`, `cap_seconds`, `session_id`, `client_submitted_at`, `supersedes_submission_id`,
 * `rework_review_id` and `standard_release_id` made nullable and `work.time_correction.decided.delta_seconds` made
 * signed, because the generated contract typed them as required and non-negative while platform-owned
 * qualification and calibration work has no engagement or placement, an online submission has no client time, a
 * reserved brief returned before it was opened has no session, and a practitioner may lower their own time (C5).
 * It said those widenings "collapse back to the contract descriptors once it lands". It has landed: §5.3 now
 * states each one's nullability and the generator types `delta_seconds` as a signed int, so the contract says what
 * Work emits and this layer has nothing left to do.
 *
 * Collapsing it is not cosmetic. `widen()` returned `EventDescriptor<type, z.ZodType<Record<string, unknown>>>`
 * through an `as unknown as` cast, which erased the payload shape — so `ctx.emit`'s `payload: z.input<D['payload']>`
 * checked NOTHING for these ten events, and a wrong or missing field would have been caught only at run time, by
 * `EVENT_PAYLOAD_INVALID` on the emit. Importing the descriptors directly puts that compile-time check back.
 */
export {
  WorkBriefConfigPublished,
  WorkBriefOpened,
  WorkBriefReported,
  WorkBriefReserved,
  WorkBriefResubmitted,
  WorkBriefReturned,
  WorkBriefSkipped,
  WorkBriefSubmitted,
  WorkBriefVoided,
  WorkItemAuthored,
  WorkItemImportCompleted,
  WorkItemImportFailed,
  WorkItemWithdrawn,
  WorkProblemReportAcknowledged,
  WorkProblemReportResolved,
  WorkProblemReportSubmitted,
  WorkTimeCorrectionDecided,
  WorkTimeCorrectionRequested,
  WorkTrainingCompleted,
  WorkWorkSessionClosed,
  WorkWorkSessionCredited,
} from '@pantheons/contracts/work';
