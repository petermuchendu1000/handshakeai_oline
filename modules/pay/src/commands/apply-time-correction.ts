/**
 * pay.ApplyTimeCorrection (17 §4.11, §5.4 `work.time_correction.decided`): routes a decided correction to its pay
 * effect. Open lines are superseded (an increase, or the practitioner's own decrease); after payment an increase is an
 * adjustment credit and a decrease is recorded as not applied (no clawback, C5). A held or included line is not
 * changed now: the command fails with `PAY.LINE_NOT_SUPERSEDABLE` (category conflict) so the consumer retries it after
 * the hold resolves or the payout settles. [decided in build: the retry is the queue 17 §5.4 describes.]
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { correctionRoute } from '../domain/line-machine';
import { linesBySource } from '../infra/lines';
import { guarded, payFail } from './_shared';
import { replacementOf, supersedeLine } from './_supersede';

const uuid = z.uuid();

export const ApplyTimeCorrection = defineCommand({
  name: 'pay.ApplyTimeCorrection',
  input: z.object({ correctionId: uuid, workSessionId: uuid, deltaSeconds: z.number().int(), outcome: z.string(), causeEventId: uuid.nullable().default(null) }),
  output: z.object({ route: z.string(), replacementLineId: uuid.nullable() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded<{ route: string; replacementLineId: string | null }>(async () => {
      if (!['auto_accepted', 'accepted'].includes(input.outcome) || input.deltaSeconds === 0) return ok({ route: 'no_change', replacementLineId: null });
      const lines = (await linesBySource(ctx.tx, 'work_session', input.workSessionId)).filter((l) => l.rateUnit === 'hour' && l.lineType !== 'outage_credit' && l.lineType !== 'protected_premium' && l.status !== 'superseded');
      const line = lines.sort((a, b) => b.revision - a.revision)[0];
      if (!line || line.status === null) return payFail('notFound', { reason: 'session_not_accrued' });
      const newCredited = Math.max(0, (line.loggedSeconds ?? 0) + input.deltaSeconds);
      const rep = replacementOf(line, { newCreditedSeconds: newCredited });
      const increase = rep.amountMinor > line.amountMinor;
      const route = correctionRoute(line.status, increase, true);
      if (route === 'queue_until_hold_resolves' || route === 'defer_until_payout') return payFail('lineNotSupersedable', { route, retry: true });
      if (route === 'not_applied' || route === 'refuse' || rep.amountMinor === line.amountMinor) {
        return ctx.asWriter('pay', async () => {
          await ctx.recordAudit({ action: 'edit', objectType: 'pay_line', objectId: line.id, subjectPractitionerId: line.practitionerId, details: { change: 'correction_not_applied', correction_id: input.correctionId } });
          return ok({ route: 'not_applied', replacementLineId: null });
        });
      }
      if (route === 'adjustment_credit') {
        // An increase after payment: an additive adjustment credit is a staff decision with a DR (17 §4.11); the
        // correction is routed to finance through a run exception rather than credited without one.
        return payFail('lineNotSupersedable', { route, reason: 'paid_line_increase_needs_adjustment' });
      }
      return ctx.asWriter('pay', async (w) => {
        const r = await supersedeLine(ctx, w, line, { newCreditedSeconds: newCredited, practitionerOwnCorrection: true, fraudFindingId: null, decisionRecordId: null, causeKey: input.correctionId, explanationCode: 'edited_time' });
        if (!r.ok) return r;
        return ok({ route: 'supersede', replacementLineId: r.value.replacementLineId });
      });
    }),
});
