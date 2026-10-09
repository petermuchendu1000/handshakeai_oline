/**
 * Queries Work calls in other modules (15 §8 "sync query" rows), as consumer-side descriptors. The owners have not
 * published typed descriptors yet (their `packages/contracts/src/<schema>/descriptors.ts` lists names only), so these
 * shapes are Work's proposal [decided in build: reported to 12, 13, 14, 17, 18, 25]; when an owner publishes its
 * descriptor this file re-exports it instead.
 *
 * Every call fails closed (AP11): an unregistered query (`<MODULE>.QUERY_NOT_REGISTERED`) or an error means no
 * reservation, no rate, no Protected item. Nothing is guessed.
 */
import { instantSchema, queryDescriptor, type Instant, type QueryCaller, type DbTransaction } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();

/** 13 `GetPinnedStandard` (X2): the Standard version new work on an engagement pins at an instant. */
export const LabsGetPinnedStandard = queryDescriptor({
  name: 'labs.GetPinnedStandard',
  input: z.object({ engagementId: uuid, at: instantSchema }),
  output: z.object({ standardVersionId: uuid, versionLabel: z.string() }),
});

/** 13 `GetStandardVersion`: clause IDs of a (immutable) version, for validation and the Standards panel. */
export const LabsGetStandardVersion = queryDescriptor({
  name: 'labs.GetStandardVersion',
  input: z.object({ standardVersionId: uuid }),
  output: z.object({
    standardVersionId: uuid,
    versionLabel: z.string(),
    effectiveFrom: instantSchema.nullable(),
    clauses: z.array(z.object({ clauseId: uuid, code: z.string(), title: z.string(), body: z.string() })),
  }),
});

/** 13 `GetStandardDiff`: the grace strip ("v3.3 takes effect 21 Oct. 3 clauses change"). */
export const LabsGetStandardDiff = queryDescriptor({
  name: 'labs.GetStandardDiff',
  input: z.object({ standardVersionId: uuid }),
  output: z.object({ nextVersionLabel: z.string(), effectiveAt: instantSchema, changedClauseIds: z.array(uuid) }).nullable(),
});

/** 13 `GetEngagementTerms`: facts E-23 and W-01 show beside the queue (name, sector, terms, disclosure band). */
export const LabsGetEngagementTerms = queryDescriptor({
  name: 'labs.GetEngagementTerms',
  input: z.object({ engagementId: uuid }),
  output: z.object({
    engagementId: uuid,
    displayName: z.string(),
    clientSector: z.string().nullable(),
    status: z.string(),
    noticeDays: z.number().int().nullable(),
    proctoringRequired: z.boolean(),
  }),
});

/** 13 `GetTrainingModule` (E-21): the module's lessons and the Standard version it teaches (C3). */
export const LabsGetTrainingModule = queryDescriptor({
  name: 'labs.GetTrainingModule',
  input: z.object({ trainingModuleId: uuid }),
  output: z.object({
    trainingModuleId: uuid,
    engagementId: uuid,
    standardVersionId: uuid,
    status: z.enum(['draft', 'published', 'retired']),
    title: z.string(),
    lessons: z.array(z.object({ key: z.string(), title: z.string(), required: z.boolean(), hasKnowledgeCheck: z.boolean() })),
  }),
});

/** 18 `GetActiveRestrictions` (35 R-096): read inside `ReserveNextBrief`, same transaction. */
export const StandingGetActiveRestrictions = queryDescriptor({
  name: 'standing.GetActiveRestrictions',
  input: z.object({ practitionerId: uuid }),
  output: z.object({
    restrictions: z.array(
      z.object({
        restrictionId: uuid,
        scope: z.enum(['new_briefs', 'engagement', 'account', 'field', 'other']),
        engagementId: uuid.nullable(),
        inFlightPolicy: z.enum(['finish_and_pay', 'return_and_pay']),
      }),
    ),
  }),
});

/** 25 `GetProtectedSettings` (X12, C14): opt-in, categories and whether the exposure cap is reached. */
export const OpsGetProtectedSettings = queryDescriptor({
  name: 'ops.GetProtectedSettings',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ optedIn: z.boolean(), categories: z.array(z.string()).nullable(), capReached: z.boolean(), capResetAt: instantSchema.nullable() }),
});

/** 17 `GetRateCard` (35 R-100): the overrun cap for a brief type (C1). */
export const PayGetRateCard = queryDescriptor({
  name: 'pay.GetRateCard',
  input: z.object({ paySubject: z.string(), briefTypeCode: z.string(), engagementId: uuid.nullable(), at: instantSchema }),
  output: z.object({ capSeconds: z.number().int().positive() }),
});

/** 17 `GetPayOverview`: pending pay for W-06 (a Ledger figure). */
export const PayGetPayOverview = queryDescriptor({
  name: 'pay.GetPayOverview',
  input: z.object({}),
  output: z.object({ pendingMinor: z.string(), currency: z.string(), nextPayRunOn: z.string().nullable() }),
});

/** 12 `GetQualificationRunSpec` (proposed to 12, 15 §8): pool, count, configuration, rate snapshot, cap. */
export const VettingGetQualificationRunSpec = queryDescriptor({
  name: 'vetting.GetQualificationRunSpec',
  input: z.object({ attemptId: uuid }),
  output: z.object({
    attemptId: uuid,
    practitionerId: uuid,
    poolId: uuid,
    briefCount: z.number().int().positive(),
    briefConfigVersionId: uuid,
    standardVersionId: uuid,
    rate: z.object({ amountMinor: z.string(), unit: z.enum(['hour', 'brief', 'item', 'review', 'module']), currency: z.string() }),
    capSeconds: z.number().int().positive(),
  }),
});

/** 14 placement facts when an event payload does not carry them (locked rate, tenant). */
export const StaffingGetPlacement = queryDescriptor({
  name: 'staffing.GetPlacement',
  input: z.object({ placementId: uuid }),
  output: z.object({
    placementId: uuid,
    engagementId: uuid,
    practitionerId: uuid,
    labOrgId: uuid,
    status: z.string(),
    lockedRate: z.object({ amountMinor: z.string(), unit: z.enum(['hour', 'brief', 'item', 'review', 'module']), currency: z.string() }).nullable(),
    readyAt: instantSchema.nullable(),
  }),
});

/** 14 `GetPanelOutlook` (W-07 outlook card). */
export const StaffingGetPanelOutlook = queryDescriptor({
  name: 'staffing.GetPanelOutlook',
  input: z.object({ engagementId: uuid.nullable() }),
  output: z.object({ expectedWeekOf: z.string().nullable(), reasonKey: z.string().nullable() }),
});

/** 16 `GetReviewDetail` (rework banner and issue pins). */
export const QualityGetReviewDetail = queryDescriptor({
  name: 'quality.GetReviewDetail',
  input: z.object({ briefId: uuid }),
  output: z
    .object({
      reviewId: uuid,
      mustFixCount: z.number().int().nonnegative(),
      noteCount: z.number().int().nonnegative(),
      refereeLabel: z.string(),
      issues: z.array(z.object({ issueId: uuid, severity: z.enum(['must_fix', 'note']), category: z.string(), clauseId: uuid.nullable(), anchor: z.unknown(), comment: z.string() })),
    })
    .nullable(),
});

export type UpstreamResult<T> = { ok: true; value: T } | { ok: false; code: string };

/** Calls an upstream query; any failure (including not registered) is returned as a code, never thrown. */
export async function callUpstream<D extends Parameters<QueryCaller>[0]>(query: QueryCaller, tx: DbTransaction, d: D, input: z.input<D['input']>): Promise<UpstreamResult<z.output<D['output']>>> {
  try {
    const r = await query(d, tx, input);
    return r.ok ? { ok: true, value: r.value } : { ok: false, code: r.error.code };
  } catch {
    return { ok: false, code: `${d.module.toUpperCase()}.DEPENDENCY_UNAVAILABLE` };
  }
}

export type { Instant };
