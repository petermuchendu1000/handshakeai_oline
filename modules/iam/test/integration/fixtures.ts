/**
 * Harness variants the rest of module 10 needs (37 §13): the same rolled-back-transaction harness, plus
 *
 *   · fakes for the two upstream queries the closure guard reads (`pay.GetPayOwed`,
 *     `staffing.ListActivePlacements`), so a test can say "pay is owed", "nothing is owed" or — by leaving
 *     them unregistered — "we could not find out", which is the fail-closed case C5 depends on;
 *   · a Decision Recorder, because the staff-access commands are consequential and fail closed with
 *     `STANDING.KERNEL_NOT_WIRED` without one (37 §5).
 */
import { createDbHarness, dbActors, type Harness as DbHarness } from '@pantheons/testing/db';
import { defineQuery, fail, ok, type QueryDefinition } from '@pantheons/kernel';
import { assertDecisionsWouldBeAccepted, clearRecordedDecisions, decisions, recordedDecisions } from './decisions';
import { GetPayOwed } from '@pantheons/contracts/pay';
import { ListActivePlacements } from '@pantheons/contracts/staffing';
import { queries } from '../../src/registry';

export interface PayState {
  readonly owedMinor: string;
  readonly currency: string;
  readonly holdMinor?: string;
  readonly nextPayOn?: string | null;
}

/**
 * Mutable so one test can change what 17 answers between two commands (the re-check at execution, I-10-01).
 * `'unavailable'` makes the fake fail the way a timeout or an outage does, which is the case C5 must treat as
 * "pay owed is unknown" rather than "nothing is owed" (AP11).
 */
export const payState: { value: PayState | null | 'unavailable' } = { value: { owedMinor: '0', currency: 'GBP' } };
export const placementState: { count: number } = { count: 0 };

const fakePayOwed = defineQuery(GetPayOwed, {
  handler: async () => {
    if (payState.value === 'unavailable') return fail({ code: 'PAY.DEPENDENCY', category: 'dependency' });
    const s = payState.value;
    const owed =
      s === null || s.owedMinor === '0'
        ? []
        : [{ currency: s.currency, submittedMinor: s.owedMinor, acceptedMinor: '0', heldMinor: '0', inPaymentMinor: '0', owedMinor: s.owedMinor }];
    const holds =
      s?.holdMinor === undefined
        ? []
        : [{ holdId: crypto.randomUUID(), amountMinor: s.holdMinor, currency: s.currency, basisType: 'account_review', basisId: crypto.randomUUID(), slaClockId: null }];
    return ok({ owed, anyOwed: owed.length > 0, openDisputes: 0, activeHolds: holds, nextPayOn: s?.nextPayOn ?? null } as never);
  },
});

const fakePlacements = defineQuery(ListActivePlacements, {
  handler: async () =>
    ok({
      placements: Array.from({ length: placementState.count }, () => ({
        placementId: crypto.randomUUID(),
        practitionerId: crypto.randomUUID(),
        engagementId: crypto.randomUUID(),
        projectId: crypto.randomUUID(),
        status: 'active' as const,
        startOn: '2026-01-01',
        readyAt: null,
      })),
    }),
});

export { decisions, recordedDecisions } from './decisions';

const withUpstreams = [...queries, fakePayOwed, fakePlacements] as unknown as readonly QueryDefinition[];

/** The harness with the upstream fakes and a Decision Recorder wired. */
const harness = createDbHarness({
  name: 'iam-rest',
  queries: withUpstreams,
  decisions,
  flags: { 'iam.phone_verification': true },
});

export const closeDb = harness.closeDb;

/**
 * The `standing.*` catalogues, read on the pool rather than inside the test transaction (see `decisions.ts`).
 * The harness's login role is the owner, so RLS does not hide reference data from it.
 */
const loadCatalogues = async () => {
  const sql = harness.db().sql;
  const [actions, reasonCodes, subjectTypes] = await Promise.all([
    sql`select action, allowed_families, allowed_actor_kinds, requires_second_approver, min_reasoning_chars, default_commitments from standing.decision_action_types`,
    sql`select code, family, is_active, default_commitments from standing.reason_codes`,
    sql`select code from standing.decision_subject_types`,
  ]);
  return {
    actions: actions as never,
    reasonCodes: reasonCodes as never,
    subjectTypes: (subjectTypes as unknown as { code: string }[]).map((r) => r.code),
  };
};

/**
 * The harness's `withRollback`, plus the check that makes the Decision Recorder fake worth trusting: after the
 * test body, every Decision Record the test wrote is replayed against the live `standing.*` catalogues, which
 * is what `standing.record_decision` checks in SQL (see `decisions.ts`). A command that records an action,
 * reason code, subject type, reasoning length or commitment set 18 would refuse fails here.
 *
 * `actorKind` is the kind the recorded decisions were made by; staff unless a test says otherwise, because
 * `allowed_actor_kinds` differs between a person and a job.
 */
export async function withRollback(fn: (h: DbHarness) => Promise<void>, options: { readonly decisionActorKind?: string } = {}): Promise<void> {
  await harness.withRollback(async (h) => {
    clearRecordedDecisions();
    await fn(h);
    await assertDecisionsWouldBeAccepted(loadCatalogues, options.decisionActorKind ?? 'staff');
  });
}

/** How many Decision Records the test body wrote, for the tests that assert on the count. */
export const decisionCount = (): number => recordedDecisions().length;

export { fixtureIds, hex64, type Harness } from '@pantheons/testing/db';
export const anonymous = dbActors.anonymous;
export const staffActor = dbActors.staff;
