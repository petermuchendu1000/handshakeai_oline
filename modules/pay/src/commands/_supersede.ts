/** Supersession by reversal (17 §3.1 guard S, §4.11): the old line's position is reversed and a revision+1 replaces it. */
import { PayPayLineSuperseded } from '@pantheons/contracts/pay';
import { formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { guardS } from '../domain/line-machine';
import { hourlyAmount } from '../domain/money';
import { paidSecondsFor } from '../domain/pricing';
import { newId, type Tx } from '../infra/db';
import { insertLine, linesBySource, type LineRow, type NewLine } from '../infra/lines';
import { appendLineEvent, emitAccepted, emitAccrued, lineForEvent, openCycle, payFail } from './_shared';

export interface SupersedeSpec {
  readonly newCreditedSeconds?: number;
  readonly newAmountMinor?: bigint;
  readonly practitionerOwnCorrection: boolean;
  readonly fraudFindingId: string | null;
  readonly decisionRecordId: string | null;
  readonly causeKey: string;
  readonly explanationCode: string;
}

/** The replacement amount and seconds of a line under a correction. */
export function replacementOf(line: LineRow, spec: Pick<SupersedeSpec, 'newCreditedSeconds' | 'newAmountMinor'>): { amountMinor: bigint; loggedSeconds: number | null; paidSeconds: number | null } {
  if (spec.newCreditedSeconds !== undefined && line.rateUnit === 'hour' && line.rateMinor !== null) {
    const paid = paidSecondsFor(spec.newCreditedSeconds, line.capSeconds);
    return { amountMinor: hourlyAmount(line.rateMinor, paid), loggedSeconds: spec.newCreditedSeconds, paidSeconds: paid };
  }
  return { amountMinor: spec.newAmountMinor ?? line.amountMinor, loggedSeconds: line.loggedSeconds, paidSeconds: line.paidSeconds };
}

export async function supersedeLine(ctx: CommandContext, w: Tx, line: LineRow, spec: SupersedeSpec): Promise<Result<{ replacementLineId: string; amountMinor: bigint }>> {
  if (line.status === null) return payFail('lineNotSupersedable', { reason: 'no_state' });
  const rep = replacementOf(line, spec);
  const decision = guardS({ status: line.status, originalMinor: line.amountMinor, replacementMinor: rep.amountMinor, practitionerOwnCorrection: spec.practitionerOwnCorrection, fraudFindingWithDr: spec.fraudFindingId !== null && spec.decisionRecordId !== null });
  if (!decision.allowed) return decision.reason === 'status' ? payFail('lineNotSupersedable', { status: line.status }) : payFail('negativeAdjustmentRequiresFraudFinding');
  const cycle = await openCycle(w);
  if (cycle === null) return payFail('noOpenCycle');
  const siblings = await linesBySource(w, line.sourceType, line.sourceId);
  const revision = Math.max(...siblings.filter((s) => s.lineType === line.lineType).map((s) => s.revision)) + 1;
  const replacement: NewLine = {
    id: newId(ctx.now), practitionerId: line.practitionerId, lineType: line.lineType, direction: line.direction, sourceType: line.sourceType,
    sourceId: line.sourceId, revision, correctsLineId: line.id, cycleId: line.cycleId, workDateOn: line.workDateOn, placementId: line.placementId,
    engagementId: line.engagementId, projectId: line.projectId, labOrgId: line.labOrgId, briefId: line.briefId, fieldId: line.fieldId, level: line.level,
    rateSource: line.rateSource, rateCardId: line.rateCardId, rateMethodVersionId: line.rateMethodVersionId, rateMinor: line.rateMinor, rateUnit: line.rateUnit,
    loggedSeconds: rep.loggedSeconds, paidSeconds: rep.paidSeconds, capSeconds: line.capSeconds, estimateMinSeconds: line.estimateMinSeconds,
    estimateMaxSeconds: line.estimateMaxSeconds, units: null, premiumBps: null, baseLineId: null, amountMinor: rep.amountMinor, currency: line.currency,
    billableClass: line.billableClass, explanationCode: spec.explanationCode, decisionRecordId: spec.decisionRecordId ?? line.decisionRecordId,
    fraudFindingId: spec.fraudFindingId,
  };
  const inserted = await insertLine(w, replacement);
  if (!inserted.created) return ok({ replacementLineId: inserted.id, amountMinor: rep.amountMinor });
  const sup = await appendLineEvent(ctx, w, lineForEvent(line), { event: 'superseded', idempotencyKey: `supersede:${line.id}:${spec.causeKey}`, supersededByLineId: inserted.id, decisionRecordId: spec.decisionRecordId });
  if (!sup.ok) return sup;
  if (rep.amountMinor > 0n) {
    const first = line.status === 'submitted' ? 'submitted' : 'accepted';
    const acc = await appendLineEvent(ctx, w, lineForEvent({ ...replacement, id: inserted.id }), { event: first, idempotencyKey: `accrue:${inserted.id}`, decisionRecordId: spec.decisionRecordId });
    if (!acc.ok) return acc;
    const e1 = await emitAccrued(ctx, { ...replacement, id: inserted.id }, first, cycle.cutoffAt);
    if (!e1.ok) return e1;
    if (first === 'accepted') {
      const e2 = await emitAccepted(ctx, { ...replacement, id: inserted.id });
      if (!e2.ok) return e2;
    }
  }
  const up = rep.amountMinor >= line.amountMinor;
  const delta = up ? rep.amountMinor - line.amountMinor : line.amountMinor - rep.amountMinor;
  const ev = await ctx.emit(PayPayLineSuperseded, {
    pay_line_id: formatTypedId('pln', line.id), replacement_line_id: formatTypedId('pln', inserted.id),
    delta: { amount_minor: delta.toString(), currency: line.currency, direction: up ? 'increase' : 'decrease' },
  }, { aggregateId: line.id, subjectPractitionerId: line.practitionerId });
  if (!ev.ok) return ev;
  return ok({ replacementLineId: inserted.id, amountMinor: rep.amountMinor });
}
