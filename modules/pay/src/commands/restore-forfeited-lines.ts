/**
 * pay.RestoreForfeitedLines (17 §4.8 item 6, §5.1; 35 R-046, R-067; on `ops.case.fraud_finding_reversed`): the
 * reversal is recorded as a hold condition (forfeiture eligibility ends), and for lines already forfeited under the
 * finding a credit adjustment restores the amount with a DR citing the reversal, plus a late incident (`released_hold`).
 * Idempotent by finding id.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { q } from '../infra/db';
import { NIL_UUID, writeAdjustment } from './_adjust';
import { guarded } from './_shared';
import { recordHoldCondition } from './_holds';
import { openLateIncident } from './_late';

const uuid = z.uuid();

export const RestoreForfeitedLines = defineCommand({
  name: 'pay.RestoreForfeitedLines',
  input: z.object({ fraudFindingId: uuid, caseId: uuid.nullable().default(null), reversesDecisionRecordId: uuid.nullable().default(null), sourceEventId: uuid }),
  output: z.object({ restored: z.number().int().nonnegative() }),
  consequential: true,
  reasonFamily: 'PAY-ADJ',
  commitments: ['C5'],
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const finding = await q(ctx.tx)<{ practitioner_id: string; covered_pay_line_ids: string[] }[]>`
        select practitioner_id, covered_pay_line_ids from pay.hold_conditions where kind = 'fraud_finding_recorded' and fraud_finding_id = ${input.fraudFindingId} limit 1`;
      const f = finding[0];
      if (!f) {
        return ctx.asWriter('pay', async () => {
          const dr = await ctx.recordDecision({ action: 'PAY-ADJ/restore', reasonCode: 'PAY-ADJ/fraud_finding_reversed', reasoning: 'A fraud finding was reversed; no pay had been forfeited under it.', subject: { type: 'fraud_finding', id: input.fraudFindingId }, commitments: ['C5'] });
          return dr.ok ? ok({ restored: 0 }) : dr;
        });
      }
      const forfeited = await q(ctx.tx)<{ id: string; amount_minor: string; currency: string; hold_id: string | null }[]>`
        select l.id, l.amount_minor::text, l.currency, (select e.hold_id from pay.pay_line_events e where e.pay_line_id = l.id and e.event_type = 'forfeited' limit 1) as hold_id
          from pay.pay_lines l join pay.pay_line_states s on s.pay_line_id = l.id
         where s.status = 'forfeited' and l.id = any(${f.covered_pay_line_ids as never}::uuid[])`;
      return ctx.asWriter('pay', async (w) => {
        await recordHoldCondition(w, { kind: 'fraud_finding_reversed', practitionerId: f.practitioner_id, fraudFindingId: input.fraudFindingId, sourceEventId: input.sourceEventId });
        const dr = await ctx.recordDecision({
          action: 'PAY-ADJ/restore', reasonCode: 'PAY-ADJ/fraud_finding_reversed', reasoning: 'A fraud finding was reversed; forfeited pay is restored in full with late-pay credit (35 R-067).',
          subject: { type: 'fraud_finding', id: input.fraudFindingId }, subjectPractitionerId: f.practitioner_id, commitments: ['C5'],
          ...(input.reversesDecisionRecordId ? { authorisedByDrId: input.reversesDecisionRecordId } : {}),
        });
        if (!dr.ok) return dr;
        const byCurrency = new Map<string, bigint>();
        for (const l of forfeited) byCurrency.set(l.currency.trim(), (byCurrency.get(l.currency.trim()) ?? 0n) + BigInt(l.amount_minor));
        let restored = 0;
        for (const [currency, amount] of byCurrency) {
          const r = await writeAdjustment(ctx, w, { practitionerId: f.practitioner_id, direction: 'credit', amountMinor: amount, currency, reasonCode: 'remedy_compensation', relatedLineId: forfeited[0]?.id ?? null, disputeId: null, remedyId: null, fraudFindingId: null, decisionRecordId: toUuid(dr.value.decisionRecordId), requestedBy: NIL_UUID, approvedBy: null });
          if (!r.ok) return r;
          restored += 1;
        }
        const holdIds = [...new Set(forfeited.map((l) => l.hold_id).filter((h): h is string => h !== null))];
        for (const holdId of holdIds) {
          const amount = forfeited.filter((l) => l.hold_id === holdId).reduce((s, l) => s + BigInt(l.amount_minor), 0n);
          const li = await openLateIncident(ctx, w, { practitionerId: f.practitioner_id, subjectType: 'hold_release', holdId, payRunItemId: null, scheduledPayOn: ctx.now.slice(0, 10), affectedAmountMinor: amount, currency: forfeited[0]?.currency.trim() ?? 'GBP', cause: 'released_hold' });
          if (!li.ok) return li;
        }
        return ok({ restored });
      });
    }),
});
