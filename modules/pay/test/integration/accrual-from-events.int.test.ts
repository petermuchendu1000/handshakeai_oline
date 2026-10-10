/**
 * 17's accrual as it actually arrives: the `work.work_session.closed` subscriber, with a payload shaped exactly as
 * 15 emits it (31 §3). Two facts are checked against real Postgres, because both were cross-module gaps:
 *
 * 1. `pay_subject` is on the payload, so the handler prices the session straight away instead of dropping it for
 *    the nightly re-accrual.
 * 2. `field_id` and `rate_quote_id` are **not** on the payload and never will be — 15 holds neither and may not
 *    read 14's (R-021). 17 resolves the field from `staffing.GetPlacementSummary` and fails closed when the
 *    placement cannot be read, rather than pricing a field-rated subject off the generic card (AP11, C3).
 */
import { defineQuery, fail, ok, type DomainEvent } from '@pantheons/kernel';
import { WorkWorkSessionClosed } from '@pantheons/contracts/work';
import { afterAll, describe, expect, test } from 'vitest';
import { onWorkSessionClosed } from '../../src/subscribers';
import { StaffingGetPlacementSummary, StaffingGetPlacementTerms } from '../../src/infra/upstream';
import { createPayHarness, practitioner, reference, system } from './fixtures';

/** What the stubbed placement returns; filled once the fixture has created the practitioner. */
const placement = { id: crypto.randomUUID(), fieldId: crypto.randomUUID(), engagementId: crypto.randomUUID(), practitionerId: '00000000-0000-0000-0000-000000000000' };

const terms = defineQuery(StaffingGetPlacementTerms, {
  handler: async (_ctx, input) =>
    ok({
      placementId: input.placementId, practitionerId: placement.practitionerId, engagementId: placement.engagementId, status: 'active',
      lockedRate: { amountMinor: '5000', currency: 'GBP' }, rateUnit: 'hour', rateCardId: crypto.randomUUID(), rateMethodVersionId: crypto.randomUUID(),
      expectedWeeklySeconds: 72_000, maxWeeklySeconds: 144_000, noticeDays: 14, startOn: '2026-09-01', plannedEndOn: null,
      timeZone: 'Europe/London', readyAt: null, rateHistory: [],
    } as never),
});

const summary = defineQuery(StaffingGetPlacementSummary, {
  handler: async (_ctx, input) =>
    ok({
      placementId: input.placementId, practitionerId: placement.practitionerId, engagementId: placement.engagementId, fieldId: placement.fieldId,
      role: 'practitioner', startOn: '2026-09-01', endedOn: null, endKind: null, endingReasonCategory: null, noticeDays: 14, upheldAfterReview: false,
    } as never),
});

const noSummary = defineQuery(StaffingGetPlacementSummary, { handler: async () => fail({ code: 'STAFFING.NOT_FOUND', category: 'not_found' }) });

/** A `work.work_session.closed` envelope with the fields 15 emits, and none it does not. */
function sessionClosed(practitionerId: string, extra: Record<string, unknown> = {}): DomainEvent {
  return {
    id: crypto.randomUUID(),
    type: WorkWorkSessionClosed.type,
    version: 1,
    occurred_at: new Date().toISOString(),
    aggregate: { type: 'work_session', id: crypto.randomUUID() },
    actor: { kind: 'system', id: null },
    subject_practitioner_id: practitionerId,
    payload: {
      work_session_id: crypto.randomUUID(), subject_type: 'training_module', subject_id: crypto.randomUUID(), engagement_id: placement.engagementId,
      lab_org_id: null, focused_seconds: 3600, credited_seconds: 3600, is_rework: false, closed_at: new Date().toISOString(),
      placement_id: placement.id, protected_category: 'none', close_reason: 'submitted', pay_subject: 'qualification',
      paused_seconds: 0, held_seconds: 0, cap_seconds: 7200, ...extra,
    },
  } as unknown as DomainEvent;
}

const withPlacement = createPayHarness({ stubs: [terms, summary] });
const withoutSummary = createPayHarness({ stubs: [terms, noSummary] });

afterAll(async () => {
  await withPlacement.closeDb();
  await withoutSummary.closeDb();
});

describe('pay.on_work_session_closed prices the session from the event', () => {
  test('PAY-SUB: the payload carries pay_subject and no field, so the field comes from the placement', async () => {
    await withPlacement.withRollback(async (h) => {
      await reference(h);
      const pr = await practitioner(h);
      placement.practitionerId = pr.practitionerId;

      const env = await h.environment(system('pay.on_work_session_closed'));
      const r = await onWorkSessionClosed.handle(env, sessionClosed(pr.practitionerId) as never);
      expect(r.ok).toBe(true);

      const lines = await h.sql<{ field_id: string | null; level: string | null; amount_minor: string; pay_subject: string | null; placement_id: string | null }>(
        'writer_pay',
        `select l.field_id, l.level, l.amount_minor::text as amount_minor, l.placement_id, c.pay_subject
           from pay.pay_lines l left join pay.rate_cards c on c.id = l.rate_card_id where l.practitioner_id = $1`,
        [pr.practitionerId],
      );
      expect(lines.length).toBe(1);
      const line = lines[0];
      // The field is 14's, not the event's; `level` is only read once a field is known, so a non-null level proves
      // the resolution happened rather than the generic path being taken.
      expect(line?.field_id).toBe(placement.fieldId);
      expect(line?.level).toBe('practitioner');
      expect(line?.placement_id).toBe(placement.id);
      expect(line?.pay_subject).toBe('qualification');
      // One hour at the published £60/h card, which is above the £50/h lock (C3 pays the higher).
      expect(line?.amount_minor).toBe('6000');
    });
  });

  test('PAY-SUB: a session whose placement cannot be read accrues nothing (never a guessed field)', async () => {
    await withoutSummary.withRollback(async (h) => {
      await reference(h);
      const pr = await practitioner(h);
      placement.practitionerId = pr.practitionerId;

      const env = await h.environment(system('pay.on_work_session_closed'));
      const r = await onWorkSessionClosed.handle(env, sessionClosed(pr.practitionerId) as never);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe('STAFFING.NOT_FOUND');

      const lines = await h.sql<{ n: number }>('writer_pay', `select count(*)::int as n from pay.pay_lines where practitioner_id = $1`, [pr.practitionerId]);
      expect(lines[0]?.n).toBe(0);
    });
  });

  test('PAY-SUB: a payload without pay_subject is left for the re-accrual instead of being priced', async () => {
    await withPlacement.withRollback(async (h) => {
      await reference(h);
      const pr = await practitioner(h);
      placement.practitionerId = pr.practitionerId;

      const env = await h.environment(system('pay.on_work_session_closed'));
      const r = await onWorkSessionClosed.handle(env, sessionClosed(pr.practitionerId, { pay_subject: null }) as never);
      expect(r.ok).toBe(true);
      const lines = await h.sql<{ n: number }>('writer_pay', `select count(*)::int as n from pay.pay_lines where practitioner_id = $1`, [pr.practitionerId]);
      expect(lines[0]?.n).toBe(0);
    });
  });
});
