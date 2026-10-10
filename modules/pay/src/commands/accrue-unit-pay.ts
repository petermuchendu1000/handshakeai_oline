/**
 * pay.AccrueUnitPay (17 §4.1 item 3, §5.1; on `work.brief.submitted`): one `brief_unit` line for a per-unit card
 * (`rate_unit` brief or item), priced at the higher of the quote and the placement's locked unit rate (C3). Hourly
 * cards accrue nothing here: their time arrives as the closed session. Idempotent on `(brief, id, brief_unit, 0)`.
 */
import { paySubjectSchema } from '@pantheons/contracts/pay';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { billableClassFor, firstStatusFor, priceUnits, type SubmittedTimePolicy } from '../domain/pricing';
import { utcDateOf } from '../domain/schedule';
import { linesBySource } from '../infra/lines';
import { cardById, getRateCard } from '../infra/rates';
import { StaffingGetPlacementTerms } from '../infra/upstream';
import { accrueSimple } from './_accrual';
import { guarded, payFail, textParam } from './_shared';

const uuid = z.uuid();

export const AccrueUnitPay = defineCommand({
  name: 'pay.AccrueUnitPay',
  input: z.object({
    briefId: uuid, submissionId: uuid.nullable().default(null), practitionerId: uuid, paySubject: paySubjectSchema, units: z.number().int().min(1).default(1),
    placementId: uuid.nullable().default(null), engagementId: uuid.nullable().default(null), projectId: uuid.nullable().default(null),
    labOrgId: uuid.nullable().default(null), fieldId: uuid.nullable().default(null), rateQuoteId: uuid.nullable().default(null),
    submittedAt: z.string(), causeEventId: uuid.nullable().default(null),
  }),
  output: z.object({ lineId: uuid.nullable(), created: z.boolean() }),
  consequential: false,
  errors: [PAY_ERRORS.rateCardMissing.code, PAY_ERRORS.noOpenCycle.code],
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded<{ lineId: string | null; created: boolean }>(async () => {
      const existing = (await linesBySource(ctx.tx, 'brief', input.briefId)).find((l) => l.lineType === 'brief_unit' && l.revision === 0);
      if (existing) return ok({ lineId: existing.id, created: false });
      const card = (input.rateQuoteId ? await cardById(ctx.tx, input.rateQuoteId) : null)
        ?? (await getRateCard(ctx.tx, { paySubject: input.paySubject, fieldId: input.fieldId, level: null, payLocationGroup: null, at: input.submittedAt }));
      if (card === null) return payFail('rateCardMissing', { paySubject: input.paySubject });
      if (card.rateUnit !== 'brief' && card.rateUnit !== 'item') return ok({ lineId: null, created: false });
      let locked: bigint | null = null;
      if (input.placementId !== null) {
        const terms = await ctx.query(StaffingGetPlacementTerms, ctx.tx, { placementId: input.placementId, at: input.submittedAt });
        if (!terms.ok) return terms;
        if (terms.value.rateUnit === card.rateUnit) locked = BigInt(terms.value.lockedRate.amountMinor);
      }
      const policy = await textParam(ctx, 'pay.submitted_time_payable_policy');
      if (!policy.ok) return policy;
      const { line, rateBelowLock } = priceUnits(card, input.units, card.rateMinor, locked);
      return ctx.asWriter('pay', async (w) => {
        const r = await accrueSimple(ctx, w, {
          practitionerId: input.practitionerId, lineType: 'brief_unit', sourceType: 'brief', sourceId: input.briefId, amountMinor: line.amountMinor,
          currency: card.currency, rateSource: input.placementId ? 'placement_locked' : 'rate_card', rateCardId: card.rateCardId,
          rateMethodVersionId: card.rateMethodVersionId, rateMinor: line.rateMinor, rateUnit: card.rateUnit, units: input.units,
          billableClass: billableClassFor('brief_unit', input.engagementId !== null && input.labOrgId !== null),
          explanationCode: rateBelowLock ? 'priced_at_lock' : line.explanationCode, placementId: input.placementId, engagementId: input.engagementId,
          projectId: input.projectId, labOrgId: input.labOrgId, briefId: input.briefId, fieldId: input.fieldId, workDateOn: utcDateOf(input.submittedAt),
          estimateMinSeconds: card.estimateMinSeconds, estimateMaxSeconds: card.estimateMaxSeconds,
        }, firstStatusFor('brief_unit', policy.value as SubmittedTimePolicy), input.causeEventId);
        if (!r.ok) return r;
        return ok({ lineId: r.value.id, created: r.value.created });
      });
    }),
});
