/**
 * Harness variants the rest of module 10 needs (37 §13): the same rolled-back-transaction harness, plus
 *
 *   · fakes for the two upstream queries the closure guard reads (`pay.GetPayOwed`,
 *     `staffing.ListActivePlacements`), so a test can say "pay is owed", "nothing is owed" or — by leaving
 *     them unregistered — "we could not find out", which is the fail-closed case C5 depends on;
 *   · a Decision Recorder, because the staff-access commands are consequential and fail closed with
 *     `STANDING.KERNEL_NOT_WIRED` without one (37 §5).
 */
import { createDbHarness, dbActors } from '@pantheons/testing/db';
import { defineQuery, fail, formatTypedId, ok, type DecisionRecorder, type QueryDefinition } from '@pantheons/kernel';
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

/**
 * The Decision Recorder the commands see in tests.
 *
 * It answers the **typed** id `dcr_…`, because that is what the real one answers (`packages/db/src/audit.ts`).
 * This fake used to hand back a bare uuid, and that single difference hid a live defect: every
 * `decision_record_id` the staff-access commands wrote went into a uuid column, a `::uuid` cast and a
 * `z.uuid()` output untranslated, and the tests passed because the fake had already done the conversion the
 * production code was missing. A fake that is easier to satisfy than the real thing proves nothing.
 */
export const decisions: DecisionRecorder = {
  recordDecision: async () => ok({ decisionRecordId: formatTypedId('dcr', crypto.randomUUID()), ref: 'DR-2026-10-10-000001' }),
};

const withUpstreams = [...queries, fakePayOwed, fakePlacements] as unknown as readonly QueryDefinition[];

/** The harness with the upstream fakes and a Decision Recorder wired. */
export const { withRollback, closeDb } = createDbHarness({
  name: 'iam-rest',
  queries: withUpstreams,
  decisions,
  flags: { 'iam.phone_verification': true },
});

export { fixtureIds, hex64, type Harness } from '@pantheons/testing/db';
export const anonymous = dbActors.anonymous;
export const staffActor = dbActors.staff;
