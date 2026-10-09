/**
 * The events Work emits: the contract descriptors of `@pantheons/contracts/work`, with the payload fields the
 * generator could not know are absent on some paths made nullable (same type, version, ordering key and flags).
 *
 * [decided in build] The generated contract types `engagement_id`, `placement_id`, `cap_seconds`, `session_id`,
 * `client_submitted_at`, `supersedes_submission_id`, `rework_review_id` and `standard_release_id` as required and
 * `work.time_correction.decided.delta_seconds` as non-negative. Platform-owned qualification and calibration work has
 * no engagement or placement, an online submission has no client time, a reserved brief returned before it was
 * opened has no session, and a practitioner may lower their own time (C5). Rather than invent values, Work emits
 * with these widened schemas; the contract change is reported to the contracts owner, and these collapse back to the
 * contract descriptors once it lands.
 */
import { defineEvent, type AnyEventDescriptor, type EventDescriptor } from '@pantheons/kernel';
import * as c from '@pantheons/contracts/work';
import { z } from 'zod';

type ObjectDescriptor = AnyEventDescriptor & { payload: z.ZodObject };

type Widened<D extends ObjectDescriptor> = EventDescriptor<D['type'], z.ZodType<Record<string, unknown>, Record<string, unknown>>>;

function widen<D extends ObjectDescriptor>(d: D, shape: z.ZodRawShape): Widened<D> {
  return defineEvent({
    type: d.type,
    version: d.version,
    orderingKey: d.orderingKey,
    payload: d.payload.extend(shape).passthrough(),
    pii: d.pii,
    payloadSpecified: d.payloadSpecified,
    auditOnly: d.auditOnly,
    isUrgent: d.isUrgent,
  }) as unknown as Widened<D>;
}

const id = z.union([z.uuid(), z.string().regex(/^[a-z]{3}_[0-9A-HJKMNP-TV-Z]{26}$/)]);
const nid = id.nullable();
const instant = z.iso.datetime({ offset: true });

export const WorkBriefOpened = c.WorkBriefOpened;
export const WorkBriefReported = c.WorkBriefReported;
export const WorkBriefReserved = widen(c.WorkBriefReserved as unknown as ObjectDescriptor & { type: typeof c.WorkBriefReserved.type }, { engagement_id: nid });
export const WorkBriefSubmitted = widen(c.WorkBriefSubmitted as unknown as ObjectDescriptor & { type: typeof c.WorkBriefSubmitted.type }, { engagement_id: nid, client_submitted_at: instant.nullable() });
export const WorkBriefResubmitted = widen(c.WorkBriefResubmitted as unknown as ObjectDescriptor & { type: typeof c.WorkBriefResubmitted.type }, {
  engagement_id: nid,
  client_submitted_at: instant.nullable(),
  supersedes_submission_id: nid,
  rework_review_id: nid,
});
export const WorkBriefReturned = widen(c.WorkBriefReturned as unknown as ObjectDescriptor & { type: typeof c.WorkBriefReturned.type }, { session_id: nid });
export const WorkBriefSkipped = c.WorkBriefSkipped;
export const WorkBriefVoided = c.WorkBriefVoided;
export const WorkBriefConfigPublished = widen(c.WorkBriefConfigPublished as unknown as ObjectDescriptor & { type: typeof c.WorkBriefConfigPublished.type }, { standard_release_id: nid });
export const WorkItemAuthored = widen(c.WorkItemAuthored as unknown as ObjectDescriptor & { type: typeof c.WorkItemAuthored.type }, { engagement_id: nid });
export const WorkItemWithdrawn = widen(c.WorkItemWithdrawn as unknown as ObjectDescriptor & { type: typeof c.WorkItemWithdrawn.type }, { engagement_id: nid });
export const WorkItemImportCompleted = c.WorkItemImportCompleted;
export const WorkItemImportFailed = c.WorkItemImportFailed;
export const WorkProblemReportAcknowledged = c.WorkProblemReportAcknowledged;
export const WorkProblemReportResolved = c.WorkProblemReportResolved;
export const WorkProblemReportSubmitted = c.WorkProblemReportSubmitted;
export const WorkTimeCorrectionDecided = widen(c.WorkTimeCorrectionDecided as unknown as ObjectDescriptor & { type: typeof c.WorkTimeCorrectionDecided.type }, { delta_seconds: z.number().int() });
export const WorkTimeCorrectionRequested = c.WorkTimeCorrectionRequested;
export const WorkTrainingCompleted = widen(c.WorkTrainingCompleted as unknown as ObjectDescriptor & { type: typeof c.WorkTrainingCompleted.type }, { placement_id: nid });
export const WorkWorkSessionClosed = widen(c.WorkWorkSessionClosed as unknown as ObjectDescriptor & { type: typeof c.WorkWorkSessionClosed.type }, {
  engagement_id: nid,
  placement_id: nid,
  cap_seconds: z.number().int().nonnegative().nullable(),
});
export const WorkWorkSessionCredited = c.WorkWorkSessionCredited;
