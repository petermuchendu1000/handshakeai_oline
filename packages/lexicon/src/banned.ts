/**
 * THE single banned-word source (33 §2.3; 22 `LINT-BANNED`, 23 `CNT-BANNED`, 18 `STANDING.BANNED_WORDS`).
 * Every entry cites where the documents ban it. Change this list only with the playbook.
 *
 * Sources:
 *   PB §5.2  competitor_research/Positioning and messaging playbook.md §5.2 "Words to avoid"
 *   PB §10.2 the same playbook §10.2, counsel flag on employment-like words in practitioner copy
 *   22       docs/architecture/22_communications.md LINT-BANNED (the merged list, with A-30)
 *   M §0     design_research/blueprint/02_marketing_pages_M.md rule 2 "Banned in all strings"
 *   E §0     design_research/blueprint/03 and 04 (practitioner app) banned UI strings
 *   L §0     design_research/blueprint/06_lab_portal_L.md rule 3 (lexicon)
 *   A §0.6   design_research/blueprint/07_ops_admin_A.md: pretext words and "irregular activity"
 */

/**
 * Where a term is banned:
 * - `all`: every string (marketing, practitioner app, workspace, lab portal, ops, templates, CMS)
 * - `practitioner`: copy a practitioner reads (practitioner app, workspace, notices, public marketing)
 * - `standing`: Standing notification types and pages only (22: "final" in Standing types; E-40–E-43)
 */
export type BannedScope = 'all' | 'practitioner' | 'standing';

export interface BannedTerm {
  /** Stable ID for findings and allow-list comments. */
  readonly id: string;
  /** The words as the sources write them. */
  readonly display: string;
  /** Matched case-insensitively at word boundaries unless `caseSensitive`. */
  readonly pattern: RegExp;
  readonly scope: BannedScope;
  /** The playbook's replacement, when it names one. */
  readonly useInstead: string | null;
  readonly sources: readonly string[];
}

/** A phrase written as regex source (`side hustles?`), matched at word boundaries; spaces match any whitespace. */
function words(phrase: string, flags = 'i'): RegExp {
  const body = phrase.split(/\s+/).join('\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, `${flags}u`);
}

export const BANNED_TERMS: readonly BannedTerm[] = [
  /**
   * House rule, founder's instruction (17 October 2026): the em dash is banned outright in every
   * string this system produces, with no exception and no audience carve-out. It is the one entry
   * here that is not drawn from a competitor teardown: it is ours, and it is absolute. En dashes
   * stay legal because number ranges need them.
   */
  { id: 'em_dash', display: 'em dash', pattern: /\u2014/u, scope: 'all', useInstead: 'A comma, a colon, a semicolon, brackets or a full stop', sources: ['house rule'] },
  { id: 'contributor', display: 'contributor', pattern: words('contributors?'), scope: 'all', useInstead: 'Practitioner', sources: ['PB §5.2', '22', 'M §0', 'E §0', 'L §0'] },
  { id: 'tasker', display: 'tasker', pattern: words('taskers?'), scope: 'all', useInstead: 'Practitioner', sources: ['PB §5.2', '22', 'M §0', 'E §0', 'L §0'] },
  { id: 'labeler', display: 'labeler', pattern: /(?<![\p{L}\p{N}])label(?:l)?ers?(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: 'Practitioner', sources: ['PB §5.2', '22', 'M §0', 'E §0', 'L §0'] },
  { id: 'annotator', display: 'annotator', pattern: words('annotators?'), scope: 'all', useInstead: 'Practitioner', sources: ['PB §5.2', '22', 'M §0', 'E §0', 'L §0'] },
  { id: 'cb', display: 'CB', pattern: words('CBs?', ''), scope: 'all', useInstead: 'Practitioner', sources: ['PB §5.2'] },
  { id: 'fellow', display: 'fellow, fellowship', pattern: /(?<![\p{L}\p{N}])fellow(?:s|ship|ships)?(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: 'Practitioner; Referee', sources: ['PB §5.2', '22', 'M §0', 'E §0'] },
  { id: 'elite', display: 'elite', pattern: words('elite'), scope: 'all', useInstead: 'State the actual bar ("board-certified, practising")', sources: ['PB §5.2', '22', 'M §0', 'E §0', 'L §0'] },
  { id: 'top_percent', display: 'top X%', pattern: /(?<![\p{L}\p{N}])top\s+\d+(?:\.\d+)?\s*(?:%|percent)/iu, scope: 'all', useInstead: 'State the actual bar', sources: ['PB §5.2', 'M §0'] },
  { id: 'up_to_money', display: '"up to $X"', pattern: /(?<![\p{L}\p{N}])up\s+to\s+(?:[$£€]|USD|GBP|EUR)/iu, scope: 'all', useInstead: 'Median realised pay plus the range', sources: ['PB §5.2', '22', 'M §0', 'E §0'] },
  { id: 'gig', display: 'gig', pattern: words('gigs?'), scope: 'all', useInstead: 'Brief; engagement', sources: ['PB §5.2', '22', 'M §0', 'E §0'] },
  { id: 'side_hustle', display: 'side hustle', pattern: words('side hustles?'), scope: 'all', useInstead: 'Brief; engagement', sources: ['PB §5.2', '22', 'M §0'] },
  { id: 'extra_cash', display: 'extra cash', pattern: words('extra cash'), scope: 'all', useInstead: 'Paid professional work', sources: ['PB §5.2', 'M §0'] },
  { id: 'task', display: 'task (to experts)', pattern: words('tasks?'), scope: 'practitioner', useInstead: 'Brief', sources: ['PB §5.2', 'E §0'] },
  { id: 'empty_queue', display: 'empty queue', pattern: words('empty queues?'), scope: 'all', useInstead: '"No briefs available this week"', sources: ['PB §5.2', 'E §0'] },
  { id: 'eq', display: 'EQ', pattern: words('EQ', ''), scope: 'all', useInstead: '"No briefs available this week"', sources: ['PB §5.2'] },
  { id: 'waiting_list', display: '"waiting list"', pattern: words('waiting lists?'), scope: 'all', useInstead: '"No briefs available this week"', sources: ['PB §5.2', 'E §0'] },
  { id: 'offboard', display: 'offboard', pattern: /(?<![\p{L}\p{N}])off-?board(?:s|ed|ing)?(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: '"End an engagement" (with notice)', sources: ['PB §5.2', '22', 'M §0', 'E §0'] },
  { id: 'deactivate', display: 'deactivate', pattern: /(?<![\p{L}\p{N}])deactivat(?:e|es|ed|ing|ion)(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: '"Account review" (with reasons)', sources: ['PB §5.2', '22', 'M §0', 'E §0'] },
  { id: 'purge', display: 'purge', pattern: /(?<![\p{L}\p{N}])purg(?:e|es|ed|ing)(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: '"End an engagement"; "account review"', sources: ['PB §5.2', 'E §0'] },
  { id: 'unapproved', display: '"unapproved"', pattern: words('unapproved'), scope: 'all', useInstead: '"Account review" (with reasons)', sources: ['PB §5.2'] },
  { id: 'decision_is_final', display: '"decision is final"', pattern: words('decision is final'), scope: 'all', useInstead: '"You can ask for a review"', sources: ['22', 'A §0.6'] },
  { id: 'final_decision', display: '"final decision"', pattern: words('final decisions?'), scope: 'all', useInstead: '"You can ask for a review"', sources: ['PB §5.2', 'M §0', 'E §0'] },
  { id: 'no_appeal', display: '"no appeal"', pattern: words('no appeals?'), scope: 'all', useInstead: '"You can ask for a review"', sources: ['PB §5.2', '22', 'M §0', 'E §0'] },
  { id: 'final', display: '"final" (Standing)', pattern: words('final'), scope: 'standing', useInstead: '"You can ask for a review"', sources: ['22', 'E §0 (E-40–E-43)'] },
  { id: 'transparent', display: 'transparent (adjective)', pattern: /(?<![\p{L}\p{N}])transparent(?:ly)?(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: '"We publish…"', sources: ['PB §5.2', '22', 'M §0', 'E §0', 'L §0'] },
  { id: 'irregular_activity', display: '"irregular activity"', pattern: words('irregular activity'), scope: 'all', useInstead: 'The specific finding and its evidence', sources: ['22', 'A §0.6'] },
  { id: 'earning_opportunity', display: '"earning opportunity"', pattern: /(?<![\p{L}\p{N}])earning\s+opportunit(?:y|ies)(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: '"Paid professional work, on your schedule" (only if true)', sources: ['PB §5.2'] },
  { id: 'data_factory', display: 'data factory, foundry, assembly line', pattern: /(?<![\p{L}\p{N}])(?:data\s+factor(?:y|ies)|foundr(?:y|ies)|assembly\s+lines?)(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: 'Panel; practice', sources: ['PB §5.2', 'M §0', 'L §0'] },
  { id: 'ai_interview', display: 'AI interview, AI recruiter', pattern: /(?<![\p{L}\p{N}])AI\s+(?:interviews?|recruiters?)(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: '"Screening conversation, decided by a person"', sources: ['PB §5.2', 'E §0'] },
  { id: 'luddite', display: 'Luddite, doomer, doom loop', pattern: /(?<![\p{L}\p{N}])(?:luddites?|doomers?|doom\s+loops?)(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: '"Fair concern"', sources: ['PB §5.2'] },
  { id: 'millions_of_experts', display: '"millions of experts"', pattern: words('millions of experts'), scope: 'all', useInstead: '"N practitioners paid in the last 30 days"', sources: ['PB §5.2', 'M §0', 'L §0'] },
  { id: 'no_experience_needed', display: '"no experience needed"', pattern: words('no experience needed'), scope: 'all', useInstead: null, sources: ['M §0'] },
  { id: 'workforce', display: 'workforce', pattern: words('workforces?'), scope: 'all', useInstead: 'Panel', sources: ['L §0'] },
  { id: 'best_in_class', display: '"best-in-class"', pattern: /(?<![\p{L}\p{N}])best[-\s]in[-\s]class(?![\p{L}\p{N}])/iu, scope: 'all', useInstead: null, sources: ['L §0'] },
  { id: 'payout', display: 'payout (practitioner copy)', pattern: /(?<![\p{L}\p{N}])pay-?outs?(?![\p{L}\p{N}])/iu, scope: 'practitioner', useInstead: 'Pay', sources: ['PB §5.3', '22'] },
  { id: 'hiring', display: 'hiring (counsel)', pattern: words('hiring'), scope: 'practitioner', useInstead: null, sources: ['22', 'PB §10.2', 'M §0'] },
  { id: 'promotion', display: 'promotion (counsel)', pattern: words('promotions?'), scope: 'practitioner', useInstead: 'level', sources: ['22', 'PB §10.2', 'M §0'] },
  { id: 'performance_review', display: '"performance review" (counsel)', pattern: words('performance reviews?'), scope: 'practitioner', useInstead: 'review record', sources: ['PB §10.2', 'M §0'] },
  { id: 'dismissal', display: 'dismissal (counsel)', pattern: words('dismissals?'), scope: 'practitioner', useInstead: 'ending an engagement', sources: ['22', 'PB §10.2', 'M §0'] },
  { id: 'severance', display: 'severance (counsel)', pattern: words('severance'), scope: 'practitioner', useInstead: 'wind-down pay', sources: ['22', 'PB §10.2', 'M §0'] },
  { id: 'our_team', display: '"our team", "our people", "work for us" (counsel)', pattern: /(?<![\p{L}\p{N}])(?:our\s+team|our\s+people|work\s+for\s+us)(?![\p{L}\p{N}])/iu, scope: 'practitioner', useInstead: 'practitioners on our panels', sources: ['22', 'PB §10.2', 'M §0'] },
];

/**
 * Pretext words (A §0.6, 22 `LINT-PRETEXT`): banned as stand-alone reasons and in practitioner text
 * unless an evidence block follows. Callers decide what counts as evidence in their medium
 * (22: an `{evidence_list}` or `{reason_text}` variable in the same block).
 */
export const PRETEXT_TERMS: readonly { readonly id: string; readonly pattern: RegExp }[] = [
  { id: 'quality', pattern: /(?<![\p{L}\p{N}])quality(?![\p{L}\p{N}])/iu },
  { id: 'fit', pattern: /(?<![\p{L}\p{N}])fit(?![\p{L}\p{N}])/iu },
  { id: 'performance', pattern: /(?<![\p{L}\p{N}])performance(?![\p{L}\p{N}])/iu },
  { id: 'calibration_drift', pattern: /(?<![\p{L}\p{N}])calibration\s+drift(?![\p{L}\p{N}])/iu },
];
