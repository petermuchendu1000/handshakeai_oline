/**
 * pay.EscalatePayDispute and the appeal outcome (17 §3.4, §5.4 `standing.appeal.submitted` / `.decided`): a query
 * decided at level 2 becomes `escalated` with the appeal id; the appeal decision resolves it at level 3 and applies
 * money remedies as credit adjustments carrying 18's appeal DR (no new staff decision is made in pay).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { q } from '../infra/db';
import { NIL_UUID, writeAdjustment } from './_adjust';
import { getDispute } from './_disputes';
import { guarded } from './_shared';

const uuid = z.uuid();

export const EscalatePayDispute = defineCommand({
  name: 'pay.EscalatePayDispute',
  input: z.object({
    disputeId: uuid,
    appealId: uuid,
    phase: z.enum(['submitted', 'decided']),
    outcome: z.enum(['upheld', 'partly_upheld', 'overturned']).nullable().default(null),
    appealDrId: uuid.nullable().default(null),
    remedies: z.array(z.object({ remedyId: uuid, amountMinor: z.string().regex(/^[1-9][0-9]*$/), currency: z.string().regex(/^[A-Z]{3}$/) })).default([]),
  }),
  output: z.object({ disputeId: uuid, status: z.string() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const d = await getDispute(ctx.tx, input.disputeId);
      if (!d) return ok({ disputeId: input.disputeId, status: 'not_found' });
      return ctx.asWriter('pay', async (w) => {
        if (input.phase === 'submitted') {
          if (d.status === 'resolved' && d.decisionLevel >= 2) await q(w)`update pay.pay_disputes set status = 'escalated', appeal_id = ${input.appealId} where id = ${d.id} and status = 'resolved'`;
          return ok({ disputeId: d.id, status: 'escalated' });
        }
        if (d.status !== 'escalated' || input.appealDrId === null) return ok({ disputeId: d.id, status: d.status });
        let total = 0n;
        for (const r of input.remedies) {
          const exists = await q(w)<{ n: number }[]>`select count(*)::int as n from pay.adjustments where remedy_id = ${r.remedyId}`;
          if ((exists[0]?.n ?? 0) > 0) continue;
          const a = await writeAdjustment(ctx, w, { practitionerId: d.practitionerId, direction: 'credit', amountMinor: BigInt(r.amountMinor), currency: r.currency, reasonCode: 'remedy_compensation', relatedLineId: null, disputeId: d.id, remedyId: r.remedyId, fraudFindingId: null, decisionRecordId: input.appealDrId, requestedBy: NIL_UUID, approvedBy: null });
          if (!a.ok) return a;
          total += BigInt(r.amountMinor);
        }
        const outcome = total > 0n ? 'paid_in_part' : input.outcome === 'overturned' ? 'paid_in_full' : 'no_change';
        await q(w)`update pay.pay_disputes set status = 'resolved', decision_level = 3, outcome = ${outcome}, decision_dr_id = ${input.appealDrId} where id = ${d.id} and status = 'escalated'`;
        return ok({ disputeId: d.id, status: 'resolved' });
      });
    }),
});
