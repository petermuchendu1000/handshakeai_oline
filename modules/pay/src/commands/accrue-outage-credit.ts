/**
 * pay.AccrueOutageCredit (17 §4.1 item 6a; C1, D-35, 35 R-046; on `work.work_session.credited`): an `outage_credit`
 * line for the credited seconds at the rate the session's time line was priced at. Idempotent per
 * `(work_session, id, outage_credit, revision)`; a later credit for the same session is the next revision.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { priceOutageCredit } from '../domain/pricing';
import { linesBySource } from '../infra/lines';
import { accrueSimple } from './_accrual';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const AccrueOutageCredit = defineCommand({
  name: 'pay.AccrueOutageCredit',
  input: z.object({ workSessionId: uuid, creditedSeconds: z.number().int().min(1), creditRef: z.string().min(1).max(200), causeEventId: uuid.nullable().default(null) }),
  output: z.object({ lineId: uuid, created: z.boolean() }),
  consequential: false,
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const lines = await linesBySource(ctx.tx, 'work_session', input.workSessionId);
      const base = lines.find((l) => l.rateUnit === 'hour' && l.revision === 0 && l.lineType !== 'outage_credit' && l.lineType !== 'protected_premium');
      if (!base || base.rateMinor === null) return payFail('notFound', { reason: 'session_not_accrued', workSessionId: input.workSessionId });
      const credits = lines.filter((l) => l.lineType === 'outage_credit');
      const revision = credits.length;
      const priced = priceOutageCredit(base.rateMinor, input.creditedSeconds);
      return ctx.asWriter('pay', async (w) => {
        const r = await accrueSimple(ctx, w, {
          practitionerId: base.practitionerId, lineType: 'outage_credit', sourceType: 'work_session', sourceId: input.workSessionId, revision,
          correctsLineId: revision === 0 ? null : (credits[credits.length - 1]?.id ?? null), amountMinor: priced.amountMinor, currency: base.currency,
          rateSource: base.rateSource, rateCardId: base.rateCardId, rateMethodVersionId: base.rateMethodVersionId, rateMinor: base.rateMinor, rateUnit: 'hour',
          loggedSeconds: input.creditedSeconds, paidSeconds: input.creditedSeconds, billableClass: 'non_billable', explanationCode: 'outage_credit',
          placementId: base.placementId, engagementId: base.engagementId, projectId: base.projectId, labOrgId: base.labOrgId, briefId: base.briefId,
          fieldId: base.fieldId, workDateOn: base.workDateOn,
        }, 'accepted', input.causeEventId);
        if (!r.ok) return r;
        return ok({ lineId: r.value.id, created: r.value.created });
      });
    }),
});
