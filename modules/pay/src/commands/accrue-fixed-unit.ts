/**
 * pay.AccrueFixedUnit (v1; 17 §4.1 item 6b, §5.1; 35 R-111): background checks, reference letters, counselling
 * sessions and accepted contributions are paid as one `fixed_unit` line from the card for the pay subject, with no
 * work session. A missing card is a `rate_card_missing` failure, never a zero line. `AccrueCounsellingSession` is this
 * command with `paySubject = counselling_session` (R-046).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { priceFixedUnit } from '../domain/pricing';
import { linesBySource } from '../infra/lines';
import { getRateCard } from '../infra/rates';
import { accrueSimple } from './_accrual';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();

export const AccrueFixedUnit = defineCommand({
  name: 'pay.AccrueFixedUnit',
  input: z.object({
    practitionerId: uuid,
    sourceType: z.enum(['background_check', 'reference_letter', 'welfare_referral', 'contribution']),
    sourceId: uuid,
    paySubject: z.enum(['background_check', 'reference_letter', 'counselling_session', 'contribution']),
    engagementId: uuid.nullable().default(null),
    occurredAt: z.string(),
    causeEventId: uuid.nullable().default(null),
  }),
  output: z.object({ lineId: uuid, created: z.boolean() }),
  consequential: false,
  errors: [PAY_ERRORS.rateCardMissing.code],
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const existing = (await linesBySource(ctx.tx, input.sourceType, input.sourceId)).find((l) => l.lineType === 'fixed_unit' && l.revision === 0);
      if (existing) return ok({ lineId: existing.id, created: false });
      const card = await getRateCard(ctx.tx, { paySubject: input.paySubject, fieldId: null, level: null, payLocationGroup: null, at: input.occurredAt });
      if (card === null) return payFail('rateCardMissing', { paySubject: input.paySubject });
      const p = priceFixedUnit(card);
      return ctx.asWriter('pay', async (w) => {
        const r = await accrueSimple(ctx, w, {
          practitionerId: input.practitionerId, lineType: 'fixed_unit', sourceType: input.sourceType, sourceId: input.sourceId, amountMinor: p.amountMinor,
          currency: card.currency, rateSource: 'rate_card', rateCardId: card.rateCardId, rateMethodVersionId: card.rateMethodVersionId, rateMinor: card.rateMinor,
          rateUnit: card.rateUnit, units: 1, billableClass: input.engagementId ? 'billable' : 'absorbed', explanationCode: p.explanationCode,
          engagementId: input.engagementId,
        }, 'accepted', input.causeEventId);
        if (!r.ok) return r;
        return ok({ lineId: r.value.id, created: r.value.created });
      });
    }),
});
