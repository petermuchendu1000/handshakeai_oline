/**
 * Glossary-locked terms (00 §13): constants, never translated as free words. "Words to own" and the
 * replacements for industry jargon come from playbook §5.1 and §5.3.
 */
export const LOCKED_TERMS = [
  'Practitioner',
  'Brief',
  'Engagement',
  'Panel',
  'Referee',
  'Standard',
  'Good Standing',
  'Practice Record',
  'Open Ledger',
  'Work log',
  'Pay sheet',
  'Whole-Time Pay',
  'Rate Lock',
  'Rule Lock',
  'Wind-Down Pay',
  'Protected Assignment',
] as const;
export type LockedTerm = (typeof LOCKED_TERMS)[number];

/** Playbook §5.3: industry term → our term. */
export const REPLACEMENTS: readonly { readonly industry: readonly string[]; readonly ours: string; readonly note: string }[] = [
  { industry: ['Contributor', 'labeler', 'tasker', 'AI tutor', 'fellow'], ours: 'Practitioner', note: 'Levels: Practitioner, Senior Practitioner, Referee, Standards Author, Panel Lead' },
  { industry: ['Task'], ours: 'Brief', note: 'Each brief shows its expected time and rate' },
  { industry: ['Project'], ours: 'Engagement', note: 'Always shown with expected length and notice terms' },
  { industry: ['Talent network', 'pool'], ours: 'Panel', note: 'Opened only when there is work (C7)' },
  { industry: ['EQ (empty queue)'], ours: 'No briefs this week', note: 'Reported, never hidden (C6)' },
  { industry: ['Onboarding', 'evals', 'assessment'], ours: 'Paid qualification', note: 'Always paid (C1)' },
  { industry: ['Offboarding', 'deactivation'], ours: 'Ending an engagement / account review', note: 'Both governed by Good Standing (C2, C4, C5)' },
  { industry: ['Quality score'], ours: 'Review record', note: 'Evidence visible to the practitioner' },
  { industry: ['QM', 'reviewer'], ours: 'Referee', note: 'Qualified in the field (C10)' },
  { industry: ['Rate card'], ours: 'Pay sheet', note: 'Published method (C17)' },
  { industry: ['Payout'], ours: 'Pay', note: '' },
  { industry: ['Monitoring', 'time tracking'], ours: 'Work log', note: 'Output-based (C9)' },
  { industry: ['Ground truth', 'golden answers'], ours: 'Reference verdicts', note: '' },
  { industry: ['Rubric'], ours: 'Standard', note: 'Authored by a Standards Author' },
  { industry: ['RLHF', 'human data (to lay audiences)'], ours: 'Expert judgment for AI', note: '' },
];

/** Playbook §5.1 "Words to own". */
export const WORDS_TO_OWN = [
  'Practitioner',
  'Judgment',
  'Verdict',
  'Referee',
  'Good Standing',
  'Notice',
  'Reasons',
  'Review',
  'Paid in full',
  'We publish',
  'Engagement',
  'Brief',
  'Record',
  'Independent',
  'Measured',
] as const;
