/**
 * Queries 17 calls in other modules (17 §8). `@pantheons/contracts/<schema>` names them but has no typed descriptor
 * yet for these (37 §18), so 17 declares the shape it reads, as 19 and IAM do. The owning module registers the
 * implementation (its own descriptor validates the output); until it does, a call returns
 * `<MODULE>.QUERY_NOT_REGISTERED` and pay fails closed: no line is priced on a guess (AP11). Shapes follow the
 * documents (14 §5.2 GetPlacementTerms, 19 §5.2 GetLevel, 13 §5.2, 15 §4.12); drift is reported to the owners.
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** 14: locked rate, unit, currency, expected hours and notice days of a placement at an instant (35 R-046). */
export const StaffingGetPlacementTerms = queryDescriptor({
  name: 'staffing.GetPlacementTerms',
  input: z.object({ placementId: uuid, at: z.string().optional() }),
  output: z
    .object({
      placementId: uuid,
      practitionerId: uuid,
      engagementId: uuid,
      labOrgId: uuid.nullable().optional(),
      projectId: uuid.nullable().optional(),
      fieldId: uuid.nullable().optional(),
      lockedRateMinor: z.union([z.string(), z.number()]),
      rateUnit: z.enum(['hour', 'brief', 'item', 'review', 'module', 'unit']),
      currency: z.string().regex(/^[A-Z]{3}$/),
      rateMethodVersionId: uuid.nullable().optional(),
      expectedSecondsPerWeek: z.number().int().nonnegative(),
      noticeDaysRequired: z.number().int().nonnegative(),
      startOn: date.nullable().optional(),
      plannedEndOn: date.nullable().optional(),
      status: z.string(),
      estimateMinSeconds: z.number().int().nonnegative().nullable().optional(),
      estimateMaxSeconds: z.number().int().nonnegative().nullable().optional(),
    })
    .passthrough(),
});

/** 19: the practitioner's level in a field (35 R-028). */
export const RecordGetLevel = queryDescriptor({
  name: 'record.GetLevel',
  input: z.object({ practitionerId: uuid, fieldId: uuid }),
  output: z.object({ level: z.enum(['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead']).nullable() }).passthrough(),
});

/** 13: the engagement's wind-down billing setting (35 R-104; `absorbed` until D-33). */
export const LabsGetEngagementTerms = queryDescriptor({
  name: 'labs.GetEngagementTerms',
  input: z.object({ engagementId: uuid }),
  output: z.object({ engagementId: uuid, labOrgId: uuid, sectorLabel: z.string().optional(), windDownBilling: z.enum(['absorbed', 'billed_at_cost']).optional() }).passthrough(),
});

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

/** 11: the practitioner's declared residence country (work authorisation, E-08). */
export const ProfileGetPayCountry = queryDescriptor({
  name: 'profile.GetWorkAuthorisation',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ residenceCountry: z.string().regex(/^[A-Z]{2}$/).nullable(), taxResidenceCountry: z.string().nullable().optional() }).passthrough(),
});
