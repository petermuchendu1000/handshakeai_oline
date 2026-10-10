/**
 * Queries of other modules as ops calls them: through the query registry by descriptor, never by importing the
 * module (33 §2.4). The registry resolves a call by **name** and validates the answer against the **owner's**
 * descriptor (`QueryRegistry.caller` → `executeQuery`), so a descriptor declared here is never checked against the
 * owner's contract: it only decides the type ops sees. A local copy that disagrees with the owner is therefore a
 * run-time defect and not a type error, which is why every query whose owner publishes a descriptor is imported
 * below and `tooling/arch` check 10 fails on a local copy of one.
 *
 * The six descriptors that remain are names no owner publishes yet (check 10 warns on each). Their shapes mirror the
 * owner's documented signature (module doc §5.2), parsed leniently, and every call answers
 * `<MODULE>.QUERY_NOT_REGISTERED` until the owner registers the query; the caller then applies its documented
 * failure rule (A-01 "unavailable since", G8 fail closed, claimability fail closed).
 * Owners owed a descriptor in `packages/contracts/src/<owner>/descriptors.ts`:
 *   17 `pay.ListHoldsForCase`, `pay.GetPayoutFingerprintMatches` · 20 `ledger.GetMetricStatus` ·
 *   18 `standing.ListRestrictions` (18 publishes `ListActiveRestrictions`, whose shape is not this one) ·
 *   15 `work.ListProtectedSessionTotals` · 10 `iam.GetRecoveryStatus`.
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
export { ListAtRiskClocks } from '@pantheons/contracts/platform';
export { ListPayRuns } from '@pantheons/contracts/pay';

/** 17 §5.2 `ListHoldsForCase` (G8, fraud finding guard). */
export const ListHoldsForCase = queryDescriptor({
  name: 'pay.ListHoldsForCase',
  input: z.object({ caseId: id }),
  output: z.array(loose({ holdId: id, status: z.string(), payLineIds: z.array(id), amountMinor: z.string(), currency: z.string() })),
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
