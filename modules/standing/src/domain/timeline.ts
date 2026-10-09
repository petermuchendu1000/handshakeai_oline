/**
 * The Standing timeline (E-39 to E-43 "spine": Notice → Reasons → Review → Paid in full; BP1 §3.3). Pure: which node is
 * current and the date each node shows.
 */
export type TimelineNode = { node: 'notice' | 'reasons' | 'review' | 'paid'; date: string | null; state: 'done' | 'current' | 'upcoming' };

export function reviewTimeline(r: { openedAt: string; respondByAt: string; decisionPromisedOn: string; status: string; decidedAt: string | null; appealSubmitted: boolean }): TimelineNode[] {
  const decided = ['decided', 'withdrawn', 'closed'].includes(r.status);
  const inReview = r.status === 'in_review' || r.appealSubmitted;
  const current = decided ? 'paid' : inReview ? 'review' : 'reasons';
  const order = ['notice', 'reasons', 'review', 'paid'] as const;
  const at = order.indexOf(current);
  const dates: Record<(typeof order)[number], string | null> = {
    notice: r.openedAt.slice(0, 10),
    reasons: r.respondByAt.slice(0, 10),
    review: decided ? (r.decidedAt?.slice(0, 10) ?? r.decisionPromisedOn) : r.decisionPromisedOn,
    paid: decided ? (r.decidedAt?.slice(0, 10) ?? null) : null,
  };
  return order.map((node, i) => ({ node, date: dates[node], state: decided ? 'done' : i < at ? 'done' : i === at ? 'current' : 'upcoming' }));
}

export function appealTimeline(a: { submittedAt: string; decisionDueAt: string; decidedAt: string | null }): TimelineNode[] {
  const decided = a.decidedAt !== null;
  return [
    { node: 'notice', date: null, state: 'done' },
    { node: 'reasons', date: null, state: 'done' },
    { node: 'review', date: decided ? (a.decidedAt as string).slice(0, 10) : a.decisionDueAt.slice(0, 10), state: decided ? 'done' : 'current' },
    { node: 'paid', date: decided ? (a.decidedAt as string).slice(0, 10) : null, state: decided ? 'done' : 'upcoming' },
  ];
}
