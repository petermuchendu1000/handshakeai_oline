/** Adjustments (17 §2.2.3 adjustments; C5): an append-only row plus one adjustment line, both carrying the DR. */
import { ok, type CommandContext, type Result } from '@pantheons/kernel';
import { newId, q, type Tx } from '../infra/db';
import { accrueSimple } from './_accrual';

export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export interface AdjustmentSpec {
  readonly practitionerId: string;
  readonly direction: 'credit' | 'debit';
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly reasonCode: 'time_underpaid' | 'rate_underpaid' | 'work_missing' | 'remedy_compensation' | 'dispute_outcome' | 'fraud_offset';
  readonly relatedLineId: string | null;
  readonly disputeId: string | null;
  readonly remedyId: string | null;
  readonly fraudFindingId: string | null;
  readonly decisionRecordId: string;
  readonly requestedBy: string;
  readonly approvedBy: string | null;
  readonly id?: string;
}

export async function writeAdjustment(ctx: CommandContext, w: Tx, a: AdjustmentSpec): Promise<Result<{ adjustmentId: string; lineId: string }>> {
  const id = a.id ?? newId(ctx.now);
  await q(w)`
    insert into pay.adjustments (id, practitioner_id, direction, amount_minor, currency, reason_code, related_line_id, pay_dispute_id, remedy_id,
                                 fraud_finding_id, decision_record_id, requested_by, approved_by)
    values (${id}, ${a.practitionerId}, ${a.direction}, ${a.amountMinor.toString()}, ${a.currency}, ${a.reasonCode}, ${a.relatedLineId}, ${a.disputeId},
            ${a.remedyId}, ${a.fraudFindingId}, ${a.decisionRecordId}, ${a.requestedBy}, ${a.approvedBy})`;
  const r = await accrueSimple(ctx, w, {
    practitionerId: a.practitionerId, lineType: a.direction === 'credit' ? 'adjustment_credit' : 'adjustment_debit', sourceType: 'adjustment', sourceId: id,
    amountMinor: a.amountMinor, currency: a.currency, rateSource: 'fixed_amount', billableClass: 'non_billable', explanationCode: `adjustment.${a.reasonCode}`,
    decisionRecordId: a.decisionRecordId, fraudFindingId: a.fraudFindingId,
  }, 'accepted');
  if (!r.ok) return r;
  return ok({ adjustmentId: id, lineId: r.value.id });
}

/** A recorded, unreversed fraud finding for the practitioner (the only gateway to a debit, C5). */
export async function fraudFindingActive(tx: Tx, practitionerId: string, fraudFindingId: string): Promise<boolean> {
  const rows = await q(tx)<{ n: number }[]>`
    select count(*)::int as n from pay.hold_conditions f
     where f.kind = 'fraud_finding_recorded' and f.practitioner_id = ${practitionerId} and f.fraud_finding_id = ${fraudFindingId}
       and not exists (select 1 from pay.hold_conditions r where r.kind = 'fraud_finding_reversed' and r.fraud_finding_id = f.fraud_finding_id)`;
  return (rows[0]?.n ?? 0) > 0;
}
