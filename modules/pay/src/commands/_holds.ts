/** Hold SQL and shared steps (17 §2.2.4, §3.3, §4.8; C5, X4). */
import { PayHoldReleased } from '@pantheons/contracts/pay';
import { formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { holdResolution } from '../domain/holds-disputes';
import { moneyJson } from '../domain/money';
import { iso, newId, q, type Tx } from '../infra/db';
import { getLines } from '../infra/lines';
import { appendLineEvent, lineForEvent, payFail } from './_shared';
import { maybeLateForReleasedHold } from './_late';

export interface HoldRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly reasonCode: string;
  readonly basisType: 'account_review' | 'ts_case' | 'pay_dispute' | 'review';
  readonly basisId: string;
  readonly status: 'proposed' | 'active' | 'resolved' | 'rejected';
  readonly proposedBy: string;
  readonly proposedDrId: string;
  readonly approvedBy: string | null;
  readonly heldAmountMinor: bigint;
  readonly currency: string;
  readonly holdSlaClockId: string | null;
  readonly activatedAt: string | null;
  readonly lineIds: string[];
}

export async function getHold(tx: Tx, id: string, forUpdate = false): Promise<HoldRow | null> {
  const rows = await q(tx).unsafe<{ id: string; practitioner_id: string; reason_code: string; basis_type: HoldRow['basisType']; basis_id: string; status: HoldRow['status']; proposed_by: string; proposed_dr_id: string; approved_by: string | null; held_amount_minor: string; currency: string; hold_sla_clock_id: string | null; activated_at: Date | null; line_ids: string[] | null }[]>(
    `select h.id, h.practitioner_id, h.reason_code, h.basis_type, h.basis_id, h.status, h.proposed_by, h.proposed_dr_id, h.approved_by, h.held_amount_minor::text,
            h.currency, h.hold_sla_clock_id, h.activated_at, (select array_agg(hl.pay_line_id order by hl.pay_line_id) from pay.hold_lines hl where hl.hold_id = h.id) as line_ids
       from pay.holds h where h.id = $1${forUpdate ? ' for update' : ''}`, [id]);
  const r = rows[0];
  return r ? { id: r.id, practitionerId: r.practitioner_id, reasonCode: r.reason_code, basisType: r.basis_type, basisId: r.basis_id, status: r.status, proposedBy: r.proposed_by, proposedDrId: r.proposed_dr_id, approvedBy: r.approved_by, heldAmountMinor: BigInt(r.held_amount_minor), currency: r.currency.trim(), holdSlaClockId: r.hold_sla_clock_id, activatedAt: iso(r.activated_at), lineIds: r.line_ids ?? [] } : null;
}

export async function holdsByBasis(tx: Tx, basisType: string, basisId: string): Promise<string[]> {
  const rows = await q(tx)<{ id: string }[]>`select id from pay.holds where basis_type = ${basisType} and basis_id = ${basisId} and status in ('proposed','active')`;
  return rows.map((r) => r.id);
}

export async function recordHoldCondition(w: Tx, c: { kind: 'fraud_finding_recorded' | 'fraud_finding_reversed' | 'appeal_decided' | 'basis_closed'; practitionerId: string; basisType?: string | null; basisId?: string | null; withFraudFinding?: boolean; fraudFindingId?: string | null; fraudFindingDrId?: string | null; appealId?: string | null; appealOutcome?: string | null; appealDrId?: string | null; coveredLineIds?: readonly string[]; sourceEventId: string }): Promise<boolean> {
  const rows = await q(w)<{ id: string }[]>`
    insert into pay.hold_conditions (kind, practitioner_id, basis_type, basis_id, with_fraud_finding, fraud_finding_id, fraud_finding_dr_id, appeal_id, appeal_outcome, appeal_dr_id, covered_pay_line_ids, source_event_id)
    values (${c.kind}, ${c.practitionerId}, ${c.basisType ?? null}, ${c.basisId ?? null}, ${c.withFraudFinding ?? false}, ${c.fraudFindingId ?? null}, ${c.fraudFindingDrId ?? null},
            ${c.appealId ?? null}, ${c.appealOutcome ?? null}, ${c.appealDrId ?? null}, ${(c.coveredLineIds ?? []) as never}::uuid[], ${c.sourceEventId})
    on conflict (source_event_id) do nothing returning id`;
  return rows.length > 0;
}

/** Stops a platform clock if open (best effort: a stopped or missing clock is not an error). */
export async function stopClock(w: Tx, clockId: string | null, reason: string, correlationId: string): Promise<void> {
  if (clockId === null) return;
  await q(w)`select platform.stop_clock(${clockId}::uuid, ${reason}, 'system', null, ${correlationId}::uuid)
               where exists (select 1 from platform.sla_clocks c where c.id = ${clockId}::uuid and c.status <> 'stopped')`;
}

/**
 * Releases lines of an active hold (17 §3.3, §4.8 item 5): line events `released`, the hold resolves when no line is
 * still held, the review clock stops, a released hold paid after the date it would have been paid opens a late
 * incident (`released_hold`, D-28), `pay.hold.released`.
 */
export async function releaseHoldLines(ctx: CommandContext, w: Tx, hold: HoldRow, lineIds: readonly string[] | null, decisionRecordId: string): Promise<Result<{ released: number; resolved: boolean }>> {
  if (hold.status !== 'active') return payFail('transitionInvalid', { hold: hold.id, status: hold.status });
  const targets = (await getLines(w, lineIds ?? hold.lineIds)).filter((l) => hold.lineIds.includes(l.id) && l.status === 'held' && l.holdId === hold.id);
  let amount = 0n;
  for (const l of targets) {
    const r = await appendLineEvent(ctx, w, lineForEvent(l), { event: 'released', idempotencyKey: `release:${hold.id}:${l.id}`, holdId: hold.id, decisionRecordId });
    if (!r.ok) return r;
    if (!r.value.skipped) amount += l.amountMinor;
  }
  const all = await getLines(w, hold.lineIds);
  const resolution = holdResolution(all.map((l) => ({ status: l.status ?? 'released', forfeited: l.status === 'forfeited' })));
  if (resolution !== null) {
    await q(w)`update pay.holds set status = 'resolved', resolution = ${resolution}, resolved_at = now(), resolved_dr_id = ${decisionRecordId} where id = ${hold.id} and status = 'active'`;
    await stopClock(w, hold.holdSlaClockId, 'met', ctx.actor.correlationId);
  }
  if (amount > 0n) {
    const late = await maybeLateForReleasedHold(ctx, w, hold, amount);
    if (!late.ok) return late;
    const due = ctx.now.slice(0, 10);
    const e = await ctx.emit(PayHoldReleased, { hold_id: formatTypedId('hld', hold.id), amount_released: moneyJson(amount, hold.currency), release_due_on: due }, { aggregateId: hold.id, subjectPractitionerId: hold.practitionerId, decisionRecordId });
    if (!e.ok) return e;
  }
  return ok({ released: targets.length, resolved: resolution !== null });
}

export function nilIfSystem(userId: string | null): string {
  return userId ?? '00000000-0000-0000-0000-000000000000';
}

export { newId };
