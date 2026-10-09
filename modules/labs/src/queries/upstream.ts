/**
 * Queries 13 calls in other modules (13 §8, 35 R-070, R-100, R-103), by descriptor through `ctx.query` (03 §2.6).
 * `@pantheons/contracts` carries names only for these modules so far, so 13 declares the consumer side here: the
 * name is the contract; the output is parsed with the shape 13 needs, and anything else (not registered, wrong shape,
 * error) fails closed as `LABS.DEPENDENCY_UNAVAILABLE` with the cause (13 §8 "Fail closed"). When the producing module
 * publishes typed descriptors in contracts, these move there and the local parse goes away.
 */
import { queryDescriptor, ok, type AnyQueryDescriptor, type QueryCaller, type DbTransaction, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { labsFail } from '../domain/errors';

const anyInput = z.record(z.string(), z.unknown());
const anyOutput = z.unknown();

const d = <const N extends string>(name: N) => queryDescriptor({ name, input: anyInput, output: anyOutput });

export const PayGetRateCard = d('pay.GetRateCard');
export const PayCalculateWindDown = d('pay.CalculateWindDown');
export const VettingCheckEligibility = d('vetting.CheckEligibility');
export const StaffingGetEngagementStaffingCounts = d('staffing.GetEngagementStaffingCounts');
export const StaffingGetPanelBuilder = d('staffing.GetPanelBuilder');
export const StaffingGetPanelCapacity = d('staffing.GetPanelCapacity');
export const StaffingListActivePlacements = d('staffing.ListActivePlacements');
export const StaffingGetEndingNotice = d('staffing.GetEndingNotice');
export const WorkGetEngagementQueue = d('work.GetEngagementQueue');
export const WorkCountTrainingInProgress = d('work.CountTrainingInProgress');
export const ProfileCountVerifiedPool = d('profile.CountVerifiedPool');
export const LedgerGetLedgerFigure = d('ledger.GetLedgerFigure');
export const DeliveryListDeliveries = d('delivery.ListDeliveries');
export const DeliveryGetBatch = d('delivery.GetBatch');
export const DeliveryGetDeliverySchedule = d('delivery.GetDeliverySchedule');
export const DeliveryGetNextDeliveries = d('delivery.GetNextDeliveries');
export const QualityGetPilot = d('quality.GetPilot');
export const QualityListLabIssues = d('quality.ListLabIssues');

type Descriptor = ReturnType<typeof d>;

/** Calls an upstream query and parses its output; any failure is a dependency failure naming the query. */
export async function upstream<T>(query: QueryCaller, tx: DbTransaction, descriptor: Descriptor, input: Record<string, unknown>, shape: z.ZodType<T>): Promise<Result<T>> {
  const result = await query(descriptor, tx, input);
  if (!result.ok) return labsFail('DEPENDENCY_UNAVAILABLE', { query: descriptor.name, cause: result.error.code });
  const parsed = shape.safeParse(result.value);
  if (!parsed.success) return labsFail('DEPENDENCY_UNAVAILABLE', { query: descriptor.name, cause: 'output_shape' });
  return ok(parsed.data);
}

/** Like `upstream`, but a failure becomes `null` (informative panels show "unavailable", AP13). */
export async function upstreamOrNull<T>(query: QueryCaller, tx: DbTransaction, descriptor: Descriptor, input: Record<string, unknown>, shape: z.ZodType<T>): Promise<T | null> {
  const r = await upstream(query, tx, descriptor, input, shape);
  return r.ok ? r.value : null;
}


/**
 * Calls a producer's typed query (its descriptor in `@pantheons/contracts/<module>`); any failure is a dependency
 * failure naming the query (13 §8 "Fail closed").
 */
export async function upstreamTyped<D extends AnyQueryDescriptor>(query: QueryCaller, tx: DbTransaction, descriptor: D, input: z.input<D['input']>): Promise<Result<z.output<D['output']>>> {
  const result = await query(descriptor, tx, input);
  if (!result.ok) return labsFail('DEPENDENCY_UNAVAILABLE', { query: descriptor.name, cause: result.error.code });
  return ok(result.value);
}

const minor = z.union([z.bigint(), z.number().int(), z.string().regex(/^-?\d+$/)]).transform((v) => BigInt(v));

/** 17 §5.2 `GetRateCard`: the one card that applies at an instant. */
export const rateCardShape = z
  .object({
    rateCardId: z.string(),
    rateMethodVersionId: z.string(),
    amountMinor: minor,
    unit: z.string(),
    currency: z.string(),
    protectedPremiumBps: z.number().int().nullable().optional(),
  })
  .passthrough();

/** 17 §5.2 `CalculateWindDown` (projection): an estimate, never accrued (R-103). */
export const windDownShape = z.object({ amountMinor: minor, currency: z.string().optional(), calculationSha256: z.string().optional() }).passthrough();

/** 12 `CheckEligibility`: `eligible` / `not_yet` / `not_possible`. */
export const eligibilityShape = z.object({ status: z.enum(['eligible', 'not_yet', 'not_possible']) }).passthrough();

/** 14 `GetEngagementStaffingCounts`: per engagement. */
export const staffingCountsShape = z
  .object({
    engagements: z.array(
      z
        .object({
          engagementId: z.string(),
          activePlacements: z.number().int().nonnegative(),
          openOffers: z.number().int().nonnegative().default(0),
          placementsNotEnded: z.number().int().nonnegative().optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

/** 15 `CountTrainingInProgress`. */
export const countShape = z.object({ count: z.number().int().nonnegative() }).passthrough();

/** 15 `GetEngagementQueue` used for the impact panel: briefs in flight on a version. */
export const inFlightShape = z.object({ inFlightBriefCount: z.number().int().nonnegative() }).passthrough();

/** 11 `CountVerifiedPool`. */
export const poolShape = z
  .object({ verified: z.number().int().nullable(), activeLast30Days: z.number().int().nullable(), available: z.number().int().nullable(), asOf: z.string().optional() })
  .passthrough();

/** 20 `GetLedgerFigure`. */
export const ledgerFigureShape = z.object({ value: z.number().nullable(), asOf: z.string().nullable().optional(), n: z.number().nullable().optional() }).passthrough();

/** 21 `ListDeliveries` (batch statuses for the `complete` guard). */
export const deliveriesShape = z.object({ batches: z.array(z.object({ status: z.string() }).passthrough()) }).passthrough();

/** 21 `GetBatch`: the project (and engagement) a batch belongs to. */
export const batchShape = z.object({ projectId: z.string(), engagementId: z.string().nullable().optional(), labOrgId: z.string().optional() }).passthrough();

export const looseObject = z.record(z.string(), z.unknown());
