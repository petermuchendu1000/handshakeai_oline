/**
 * Queries 17 calls in other modules (17 §8). Where the owning contract now declares the descriptor, 17 imports and
 * re-exports it, so the shape 17 reads is the shape the owner validates — the registry resolves by name and checks
 * the output against the *owner's* descriptor, so a local copy that has drifted is a runtime defect, not a type
 * error. Only `work.ListClosedSessions` has no contract yet (37 §18), so 17 declares what 15 §4.12 promises; until
 * 15 registers it the call returns `WORK.QUERY_NOT_REGISTERED` and the work-log reconciliation reports nothing
 * rather than guessing. Nothing here prices a line on a guess (AP11).
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import { GetPlacementSummary, GetPlacementTerms } from '@pantheons/contracts/staffing';
import { GetLevel } from '@pantheons/contracts/record';
import { GetEngagementTerms } from '@pantheons/contracts/labs';
import { GetSubmissionFacts } from '@pantheons/contracts/work';

const uuid = z.uuid();

/** 14: locked rate, unit, currency, expected hours and notice days of a placement at an instant (35 R-046). */
export const StaffingGetPlacementTerms = GetPlacementTerms;

/** 14: the placement's field, which 15's events cannot carry (R-021, `work.GetSubmissionFacts`); pseudonymous. */
export const StaffingGetPlacementSummary = GetPlacementSummary;

/** 19: the practitioner's level in a field (35 R-028). */
export const RecordGetLevel = GetLevel;

/** 13: the engagement's wind-down billing setting (35 R-104; `absorbed` until D-33). */
export const LabsGetEngagementTerms = GetEngagementTerms;

/** 15: the submission's placement, lab and project, because its events carry no field (R-021). */
export const WorkGetSubmissionFacts = GetSubmissionFacts;

/** 15: closed paid sessions in a window, for the work_log_vs_lines reconciliation (17 §4.12). */
export const WorkListClosedSessions = queryDescriptor({
  name: 'work.ListClosedSessions',
  input: z.object({ from: z.string(), to: z.string() }),
  output: z.array(
    z
      .object({
        workSessionId: uuid,
        practitionerId: uuid,
        subjectType: z.enum(['brief', 'review', 'training_module', 'calibration_round', 'screening_conversation']),
        subjectId: uuid,
        creditedSeconds: z.number().int().nonnegative(),
        closedAt: z.string(),
      })
      .passthrough(),
  ),
});

/**
 * 11: the practitioner's declared residence and tax residence country — the pay country for a payee row (§3.11)
 * and the tax form that follows from it. Owner, staff or system may call it, which covers accrual (system), E-33
 * (the practitioner) and ops.
 *
 * **11 owes this narrow query.** 11 publishes the declaration only inside `GetVerificationStatus`, which also
 * carries identity (document country, failure codes, handoff state, manual-review reasons), credentials and
 * background checks. 17 reading that would hand the pay module identity-verification detail it has no business
 * holding, so the gap stays open on **data-minimisation** grounds (C15; a module reads the least it needs), not
 * because the wide query is unavailable — it is available, and is the wrong contract.
 *
 * Until 11 registers it the call answers `PROFILE.QUERY_NOT_REGISTERED` and both callers degrade rather than
 * guess: an accrual still accrues and the payee is created later (§3.11 "Pay never waits for it"), and E-33 shows
 * no prefilled country. Nothing is priced or paid on a missing declaration.
 */
export const ProfileGetWorkAuthorisation = queryDescriptor({
  name: 'profile.GetWorkAuthorisation',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ residenceCountry: z.string().nullable(), taxResidenceCountry: z.string().nullable() }),
});
