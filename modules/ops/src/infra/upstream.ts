/**
 * Queries of other modules as ops calls them: through the query registry by descriptor, never by importing the
 * module (33 §2.4). Where the owner has published a typed descriptor in `@pantheons/contracts/<schema>` it is used;
 * otherwise the descriptor below mirrors the owner's documented signature (module doc §5.2), parsed leniently.
 * An owner that has not registered its query, or answers in a shape ops cannot read, is `unavailable`, and each
 * caller applies its documented failure rule (A-01 "unavailable since", G8 fail closed, claimability fail closed).
 * Owners: move the mirrored descriptors into their contracts package and this file imports them (reported).
 */
import { queryDescriptor, type AnyQueryDescriptor, type DbTransaction, type Instant, type QueryCaller } from '@pantheons/kernel';
import { z } from 'zod';
import { sql } from './db';

const id = z.string().min(1);
const loose = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough();

export { GetCommitmentHealthTiles } from '@pantheons/contracts/ledger';
export { GetVettingQueueCounts } from '@pantheons/contracts/vetting';
export { ListRecentDecisions, GetDecisionTrail, GetDecisionRecord } from '@pantheons/contracts/standing';
export { ListStaffGrants } from '@pantheons/contracts/iam';
export { ListCompletedTraining } from '@pantheons/contracts/work';
export { RenderPractitionerNotice } from '@pantheons/contracts/comms';

/** 26 §5.2 `ListAtRiskClocks` (A-01 rebuild, 35 R-035). */
export const ListAtRiskClocks = queryDescriptor({
  name: 'platform.ListAtRiskClocks',
  input: z.object({ includeOpen: z.boolean().default(true) }),
  output: z.array(loose({ clockId: id, clockCode: z.string(), subjectType: z.string(), subjectId: id, status: z.string(), dueAt: z.string(), startedAt: z.string(), labOrgId: id.nullable().optional(), subjectPractitionerId: id.nullable().optional(), breachedAt: z.string().nullable().optional(), breachExplained: z.boolean().optional() })),
});

/** 17 §5.2 `ListHoldsForCase` (G8, fraud finding guard). */
export const ListHoldsForCase = queryDescriptor({
  name: 'pay.ListHoldsForCase',
  input: z.object({ caseId: id }),
  output: z.array(loose({ holdId: id, status: z.string(), payLineIds: z.array(id), amountMinor: z.string(), currency: z.string() })),
});

/** 17 §5.2 `ListPayRuns` (A-01 upcoming irreversible events). */
export const ListPayRuns = queryDescriptor({
  name: 'pay.ListPayRuns',
  input: z.object({ upcomingHours: z.number().int().optional() }),
  output: z.array(loose({ payRunId: id, ref: z.string().nullable().optional(), scheduledFor: z.string(), status: z.string() })),
});

/** 20 §5.2 `GetMetricStatus` (claimability gate: metric live). */
export const GetMetricStatus = queryDescriptor({
  name: 'ledger.GetMetricStatus',
  input: z.object({ keys: z.array(z.string()) }),
  output: z.array(loose({ key: z.string(), status: z.string() })),
});

/** 18 §5.2 `ListRestrictions` (A-21 "Restrictions active"). */
export const ListRestrictions = queryDescriptor({
  name: 'standing.ListRestrictions',
  input: z.object({ status: z.string().default('active') }),
  output: z.array(loose({ restrictionId: id, scope: z.string(), kind: z.string(), reviewOn: z.string().nullable().optional(), accountReviewId: id.nullable().optional() })),
});

/** 15 §5.2 `ListProtectedSessionTotals` (nightly exposure reconciliation). */
export const ListProtectedSessionTotals = queryDescriptor({
  name: 'work.ListProtectedSessionTotals',
  input: z.object({ sinceDays: z.number().int() }),
  output: z.array(loose({ workSessionId: id, practitionerId: id, engagementId: id, labOrgId: id, briefId: id.nullable().optional(), categoryKeys: z.array(z.string()), focusedSeconds: z.number().int(), startedAt: z.string() })),
});

/** 17 §5.2 `GetPayoutFingerprintMatches` (`shared_payout_destination`). */
export const GetPayoutFingerprintMatches = queryDescriptor({
  name: 'pay.GetPayoutFingerprintMatches',
  input: z.object({ payoutMethodId: id }),
  output: loose({ practitionerId: id, matchingPractitionerIds: z.array(id) }),
});

/** Recovery facts for ReleaseProtectiveLock (10 MFA reset, 11 re-verification, 17 payout confirmation). */
export const GetRecoveryStatus = queryDescriptor({
  name: 'iam.GetRecoveryStatus',
  input: z.object({ practitionerId: id, since: z.string() }),
  output: loose({ reverifyIdentity: z.boolean().nullable().optional(), resetMfa: z.boolean().nullable().optional(), confirmPayoutMethod: z.boolean().nullable().optional() }),
});

export type Upstream<T> = { readonly available: true; readonly value: T } | { readonly available: false; readonly code: string };

class UpstreamFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** Calls another module's query in a savepoint; never lets its failure abort the caller's transaction. */
export async function callUpstream<D extends AnyQueryDescriptor>(query: QueryCaller, tx: DbTransaction, descriptor: D, input: z.input<D['input']>): Promise<Upstream<z.output<D['output']>>> {
  try {
    const value = await sql(tx).savepoint(async () => {
      const result = await query(descriptor, tx, input);
      if (!result.ok) throw new UpstreamFailure(result.error.code);
      return result.value as unknown;
    });
    const parsed = descriptor.output.safeParse(value);
    return parsed.success ? { available: true, value: parsed.data as z.output<D['output']> } : { available: false, code: 'OPS.DEPENDENCY_UNAVAILABLE' };
  } catch (error) {
    return { available: false, code: error instanceof UpstreamFailure ? error.code : 'OPS.DEPENDENCY_UNAVAILABLE' };
  }
}

/** An `upstream(...)` field of an ops query output. */
export function asUpstream<T>(u: Upstream<T>, since: Instant): { available: true; value: T } | { available: false; since: Instant } {
  return u.available ? { available: true, value: u.value } : { available: false, since };
}
export { ListReasonCodes } from '@pantheons/contracts/standing';
