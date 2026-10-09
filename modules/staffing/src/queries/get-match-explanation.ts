/**
 * staffing.GetMatchExplanation (14 §4.5.8; E-16 "Why no offer yet?", E-19). The practitioner's own candidate row of
 * the latest run: unmet reasons (practitioner audience only) or the tier facts, and run counts ≥ 5 only. Never
 * another practitioner's data or a rank.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetMatchExplanation } from '@pantheons/contracts/staffing';
import { isPractitioner } from '../domain/authz';
import { sql } from '../infra/db';
import { ownCandidate } from '../infra/matching-repo';
import { suppressSmallN } from './_shared';

export const getMatchExplanation = defineQuery(GetMatchExplanation, {
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const me = ctx.actor.practitionerId as string;
    const c = await ownCandidate(ctx.tx, input.engagementId, me);
    const empty = { unmet: [], reasons: [], preferredMet: 0, preferredTotal: 0, daysWaiting: 0, stepsDone: 0, stepsTotal: 0, placesOpen: null, offeredN: null, offeredAllPreferredN: null };
    if (!c) return ok({ status: 'not_evaluated' as const, ...empty });
    const summary = (await sql(ctx.tx)<{ places_open: number; offered_n: number; offered_all_preferred_n: number }[]>`select places_open, offered_n, offered_all_preferred_n from staffing.own_run_summary(${input.engagementId})`)[0];
    const mine = (r: { audience: string }) => r.audience !== 'staff';
    return ok({
      status: c.status === 'offered' ? ('offered' as const) : c.eligibility === 'eligible' ? ('eligible' as const) : ('ineligible' as const),
      unmet: c.gateResults.filter((g) => !g.passed).map((g) => ({ ...g, reasons: g.reasons.filter(mine) })),
      reasons: c.reasons.filter(mine),
      preferredMet: c.t2Met, preferredTotal: c.t2Total, daysWaiting: c.t3DaysWaiting, stepsDone: c.t4Done, stepsTotal: c.t4Total,
      placesOpen: summary ? suppressSmallN(summary.places_open) : null,
      offeredN: summary ? suppressSmallN(summary.offered_n) : null,
      offeredAllPreferredN: summary ? suppressSmallN(summary.offered_all_preferred_n) : null,
    });
  },
});
