/**
 * pay.ForfeitHeldLines (17 §3.3, §4.8 item 4, §5.1; C5, D-05; 35 R-097, PAY-I27): forfeiture only with, together, a
 * recorded fraud finding naming the lines (`PAY.FORFEIT_REQUIRES_FRAUD_FINDING`), an `upheld` or `partly_upheld` appeal
 * decision covering them (`PAY.FORFEIT_APPEAL_PENDING`) and two people: a `finance_approver` and a `ts_lead` or
 * `legal_approver`. JE 2030→5900 carrying the DR `PAY-HOLD/forfeit`; `pay.hold.forfeited`.
 */
import { PayHoldForfeited } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isFinanceApprover } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { forfeitBlocker, holdResolution, twoPersonOk } from '../domain/holds-disputes';
import { moneyJson } from '../domain/money';
import { q } from '../infra/db';
import { getLines } from '../infra/lines';
import { getHold, stopClock } from './_holds';
import { appendLineEvent, guarded, lineForEvent, payFail } from './_shared';

const uuid = z.uuid();

export const ForfeitHeldLines = defineCommand({
  name: 'pay.ForfeitHeldLines',
  input: z.object({
    holdId: uuid,
    lineIds: z.array(uuid).min(1).max(500),
    fraudFindingId: uuid,
    secondApproverUserId: uuid,
    reasoning: z.string().min(10).max(4000),
    snapshot: z.object({ templateVersionId: z.string(), channel: z.string(), text: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/) }).optional(),
  }),
  output: z.object({ forfeited: z.number().int().nonnegative(), decisionRecordId: uuid }),
  consequential: true,
  reasonFamily: 'PAY-HOLD',
  commitments: ['C5'],
  errors: [PAY_ERRORS.forfeitRequiresFraudFinding.code, PAY_ERRORS.forfeitAppealPending.code, PAY_ERRORS.secondApproverRequired.code],
  authorize: (actor) => isFinanceApprover(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const hold = await getHold(ctx.tx, input.holdId);
      if (!hold || hold.status !== 'active') return payFail('transitionInvalid', { status: hold?.status ?? null });
      const lineIds = input.lineIds.filter((id) => hold.lineIds.includes(id));
      const cond = await q(ctx.tx)<{ finding: boolean; reversed: boolean; appeal: boolean }[]>`
        select bool_and(exists (select 1 from pay.hold_conditions f where f.kind = 'fraud_finding_recorded' and f.fraud_finding_id = ${input.fraudFindingId} and x = any(f.covered_pay_line_ids))) as finding,
               exists (select 1 from pay.hold_conditions r where r.kind = 'fraud_finding_reversed' and r.fraud_finding_id = ${input.fraudFindingId}) as reversed,
               bool_and(exists (select 1 from pay.hold_conditions a where a.kind = 'appeal_decided' and a.appeal_outcome in ('upheld','partly_upheld') and x = any(a.covered_pay_line_ids))) as appeal
          from unnest(${lineIds as never}::uuid[]) as x`;
      const c = cond[0];
      const blocker = forfeitBlocker({ fraudFindingCoversLines: lineIds.length > 0 && (c?.finding ?? false), fraudFindingReversed: c?.reversed ?? false, upheldAppealCoversLines: c?.appeal ?? false, secondApproverDistinct: twoPersonOk({ actorUserId: ctx.actor.userId, otherUserId: input.secondApproverUserId, actorIsSubject: false }) });
      if (blocker === 'fraud_finding') return payFail('forfeitRequiresFraudFinding');
      if (blocker === 'appeal_pending') return payFail('forfeitAppealPending');
      if (blocker === 'second_approver') return payFail('secondApproverRequired');
      const lines = (await getLines(ctx.tx, lineIds)).filter((l) => l.status === 'held');
      const amount = lines.reduce((s, l) => s + l.amountMinor, 0n);
      return ctx.asWriter('pay', async (w) => {
        const dr = await ctx.recordDecision({
          action: 'PAY-HOLD/forfeit', reasonCode: 'PAY-HOLD/open_fraud_investigation', reasoning: input.reasoning, subject: { type: 'pay_hold', id: hold.id },
          subjectPractitionerId: hold.practitionerId, secondApproverUserId: input.secondApproverUserId, commitments: ['C5'], case: { type: hold.basisType, id: hold.basisId },
          facts: { fraud_finding_id: input.fraudFindingId, amount_minor: amount.toString(), currency: hold.currency }, ...(input.snapshot ? { snapshot: input.snapshot } : {}),
        });
        if (!dr.ok) return dr;
        for (const l of lines) {
          const r = await appendLineEvent(ctx, w, lineForEvent(l), { event: 'forfeited', idempotencyKey: `forfeit:${hold.id}:${l.id}`, holdId: hold.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
          if (!r.ok) return r;
        }
        const all = await getLines(w, hold.lineIds);
        const resolution = holdResolution(all.map((l) => ({ status: l.status ?? 'released', forfeited: l.status === 'forfeited' })));
        if (resolution !== null) {
          await q(w)`update pay.holds set status = 'resolved', resolution = ${resolution}, resolved_at = ${ctx.now}::timestamptz, resolved_dr_id = ${toUuid(dr.value.decisionRecordId)} where id = ${hold.id} and status = 'active'`;
          await stopClock(w, hold.holdSlaClockId, 'met', ctx.actor.correlationId);
        }
        const e = await ctx.emit(PayHoldForfeited, { hold_id: formatTypedId('hld', hold.id), amount: moneyJson(amount, hold.currency), fraud_finding_id: input.fraudFindingId, dr_id: toUuid(dr.value.decisionRecordId) }, { aggregateId: hold.id, subjectPractitionerId: hold.practitionerId });
        if (!e.ok) return e;
        return ok({ forfeited: lines.length, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
