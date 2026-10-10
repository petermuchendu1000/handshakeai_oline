/**
 * quality.CountAcceptedSubmissions (16 §5.2 via 35 R-070): the one fact 14 needs from Quality for referrals —
 * how many of a practitioner's submissions a Referee accepted. 14's `CreateReferralLink` gates the link on it and
 * `QualifyReferral` qualifies an invitee with it; both call as `app_system`.
 *
 * "Accepted" is a decisive, decided review banded `meets` or `exceeds` — the same definition `GetRecordReviewFacts`
 * uses for the Record's `briefs_accepted`, so the two never disagree. A count only: no review, item or lab leaves
 * this query.
 */
import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import { CountAcceptedSubmissions } from '@pantheons/contracts/quality';
import { q } from '../infra/sql';

/** The bands that count as an accepted submission (16 §4.2 decisive review bands). */
export const ACCEPTED_BANDS = ['meets', 'exceeds'] as const;

export const countAcceptedSubmissions = defineQuery(CountAcceptedSubmissions, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ n: number }[]>`
      select count(distinct r.assessment_id)::int as n
        from quality.reviews r
       where r.author_practitioner_id = ${input.practitionerId}
         and r.is_decisive and r.status = 'decided' and r.band = any(${ACCEPTED_BANDS as unknown as string[]})`;
    return ok({ count: Number(rows[0]?.n ?? 0) });
  },
});
