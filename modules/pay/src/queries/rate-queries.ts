/**
 * pay.GetRateCard, pay.GetBriefRateQuote, pay.GetReferenceFxRate (17 §5.2; 35 R-070, R-100): the published card that
 * applies, a brief's quote (placement-locked or card), and the ECB reference pair. Called by 14/15/16/13 and M-10.
 */
import { GetBriefRateQuote, GetRateCard, GetReferenceFxRate } from '@pantheons/contracts/pay';
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { getRateCard } from '../infra/rates';
import { StaffingGetPlacementTerms } from '../infra/upstream';
import { effectiveRate } from '../domain/pricing';
import { q } from '../infra/db';

function cardView(c: NonNullable<Awaited<ReturnType<typeof getRateCard>>>) {
  return { rateCardId: c.rateCardId, rateMethodId: c.rateMethodId, rateMethodVersionId: c.rateMethodVersionId, versionNo: c.versionNo, paySubject: c.paySubject, fieldId: c.fieldId, level: c.level, payLocationGroup: c.payLocationGroup, rateMinor: c.rateMinor.toString(), rateUnit: c.rateUnit, currency: c.currency, estimateMinSeconds: c.estimateMinSeconds, estimateMaxSeconds: c.estimateMaxSeconds, capSeconds: c.capSeconds, overrunCapKind: c.overrunCapKind, overrunCapMultipleBps: c.overrunCapMultipleBps, protectedPremiumBps: c.protectedPremiumBps };
}

export const getRateCardQuery = defineQuery(GetRateCard, {
  handler: async (ctx, input) => {
    const at = input.at ?? ctx.now;
    const card = await getRateCard(ctx.tx, { paySubject: input.paySubject, fieldId: input.fieldId, level: input.level, payLocationGroup: input.payLocationGroup, at, rateUnit: input.rateUnit ?? null });
    return ok(card ? cardView(card) : null);
  },
});

export const getBriefRateQuoteQuery = defineQuery(GetBriefRateQuote, {
  handler: async (ctx, input) => {
    const at = input.at ?? ctx.now;
    let lockedRateMinor: bigint | null = null;
    let lockedUnit: string | null = null;
    if (input.placementId) {
      const terms = await ctx.query(StaffingGetPlacementTerms, ctx.tx, { placementId: input.placementId, at });
      if (terms.ok) { lockedRateMinor = BigInt(terms.value.lockedRate.amountMinor); lockedUnit = terms.value.rateUnit; }
    }
    const card = await getRateCard(ctx.tx, { paySubject: input.paySubject, fieldId: input.fieldId, level: input.level ?? null, payLocationGroup: null, at });
    if (!card) return fail({ code: 'PAY.RATE_CARD_MISSING', category: 'precondition' });
    const { rateMinor, belowLock } = effectiveRate(card.rateMinor, lockedUnit === card.rateUnit ? lockedRateMinor : null);
    return ok({ rateQuoteId: card.rateCardId, rateCardId: card.rateCardId, rateMethodVersionId: card.rateMethodVersionId, versionNo: card.versionNo, rateMinor: rateMinor.toString(), rateUnit: card.rateUnit, currency: card.currency, estimateMinSeconds: card.estimateMinSeconds, estimateMaxSeconds: card.estimateMaxSeconds, capSeconds: card.capSeconds, rateSource: belowLock || lockedRateMinor !== null ? 'placement_locked' : 'rate_card', level: card.level });
  },
});

export const getReferenceFxRateQuery = defineQuery(GetReferenceFxRate, {
  handler: async (ctx, input) => {
    if (input.base === input.quote) return ok(null);
    const rows = await q(ctx.tx)<{ rate: string; fetched_at: Date }[]>`select rate::text, fetched_at from pay.fx_rates where base_currency = ${input.base} and quote_currency = ${input.quote} and source = 'ecb_reference' order by fetched_at desc limit 1`;
    const r = rows[0];
    return ok(r ? { base: input.base, quote: input.quote, rate: r.rate, fetchedAt: r.fetched_at.toISOString(), source: 'ecb_reference' as const } : null);
  },
});

