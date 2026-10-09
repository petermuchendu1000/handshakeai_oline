import { GetStandingCentre } from '@pantheons/contracts/standing';
import { defineQuery, formatTypedId, ok } from '@pantheons/kernel';
import { appealTimeline, reviewTimeline } from '../domain/timeline';
import { accountReviewsOf, appealsOf, standingEventsOf, statusOf } from '../infra/case-repo';
import { isPractitioner } from '../commands/authorize';

/**
 * `GetStandingCentre` (18 §5.2; E-39). Open items: account reviews first, then appeals on other decisions, then
 * ending notices (from the projection's history; E-40 is 14's page). Pay, rights, Advocate and Ledger sections come
 * from 17, 25, 24 and 20; while their queries are not registered the page shows them as unavailable.
 */
export const getStandingCentre = defineQuery(GetStandingCentre, {
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    const pid = ctx.actor.practitionerId as string;
    const [s, reviews, appeals, history] = await Promise.all([statusOf(ctx.tx, pid), accountReviewsOf(ctx.tx, pid), appealsOf(ctx.tx, pid), standingEventsOf(ctx.tx, pid, input.historyLimit)]);
    const openReviews = reviews.filter((r) => ['open', 'responded', 'in_review'].includes(r.status));
    const openAppealsOther = appeals.filter((a) => !a.account_review_id && ['submitted', 'assigned', 'escalated'].includes(a.status));
    const endedNotices = new Set(history.filter((h) => h.event_type === 'engagement_ended').map((h) => h.engagement_id));
    const notices = history.filter((h) => h.event_type === 'ending_notice_issued' && !endedNotices.has(h.engagement_id));
    const items = [
      ...openReviews.map((r) => {
        const live = appeals.find((a) => a.account_review_id === r.id && a.status !== 'withdrawn');
        return {
          type: 'account_review' as const, id: formatTypedId('arv', r.id), ref: r.ref, category: r.category, openedAt: r.opened_at,
          nextDate: live ? live.decision_due_at.slice(0, 10) : r.respond_by_at.slice(0, 10), nextDateKind: live ? ('decision_due' as const) : ('respond_by' as const),
          timeline: reviewTimeline({ openedAt: r.opened_at, respondByAt: r.respond_by_at, decisionPromisedOn: r.decision_promised_on, status: r.status, decidedAt: r.decided_at, appealSubmitted: live !== undefined }),
          link: `/standing/reviews/${formatTypedId('arv', r.id)}`,
        };
      }),
      ...openAppealsOther.map((a) => ({
        type: 'appeal' as const, id: formatTypedId('apl', a.id), ref: a.ref, category: a.subject_type, openedAt: a.submitted_at, nextDate: a.decision_due_at.slice(0, 10),
        nextDateKind: 'decision_due' as const, timeline: appealTimeline({ submittedAt: a.submitted_at, decisionDueAt: a.decision_due_at, decidedAt: null }), link: `/standing/reviews/${formatTypedId('dcr', a.original_dr_id)}/appeal`,
      })),
      ...notices.map((n) => ({
        type: 'ending_notice' as const, id: n.subject_id, ref: null, category: null, openedAt: n.occurred_at, nextDate: typeof n.facts['end_on'] === 'string' ? (n.facts['end_on'] as string) : null,
        nextDateKind: 'end_on' as const, timeline: [], link: n.link_route,
      })),
    ];
    return ok({
      status: {
        practitionerId: pid, status: (s?.status ?? 'good_standing') as 'good_standing', accessMode: (s?.access_mode ?? 'full') as 'full', activeScopes: s?.active_scopes ?? [],
        openAccountReviewCount: s?.open_account_review_count ?? 0, openAppealCount: s?.open_appeal_count ?? 0, activeNoticeCount: s?.active_notice_count ?? 0,
        nextNoticeEndOn: s?.next_notice_end_on ?? null, mostUrgent: s?.most_urgent_type && s.most_urgent_id ? { type: s.most_urgent_type as 'appeal', id: s.most_urgent_id } : null, computedAt: s?.computed_at ?? null,
      },
      openItems: items,
      history: history.map((h) => ({ occurredAt: h.occurred_at, eventType: h.event_type, outcomeCode: h.outcome_code, drRef: h.dr_ref, link: h.link_route, facts: h.facts })),
      unavailable: ['pay', 'rights', 'advocate', 'ledger', 'challenges', 'pay_queries'] as const,
    } as never);
  },
});
