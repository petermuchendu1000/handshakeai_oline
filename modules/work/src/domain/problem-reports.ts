/**
 * W-08 problem reports (15 §2.2 work.problem_reports, §4.8). Category → route and default brief handling, the
 * description rules, and what each handling does to the brief. Distinct from a Referee's review issues (16):
 * a practitioner never confuses "this brief is broken" with "a Referee found a problem with my verdict".
 */
import type { BriefStatus } from './machines';

export const REPORT_CATEGORIES = [
  'broken_content',
  'identical_or_empty',
  'unclear_standard',
  'outside_field_or_conflict',
  'harmful_content',
  'personal_data',
  'technical',
  'accessibility',
  'other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_ROUTES = ['delivery_lead', 'standards_author', 'welfare', 'support', 'security'] as const;
export type ReportRoute = (typeof REPORT_ROUTES)[number];

export const BRIEF_HANDLINGS = ['keep_working', 'set_aside', 'released', 'hidden_and_held'] as const;
export type BriefHandling = (typeof BRIEF_HANDLINGS)[number];

export const REPORT_RESOLUTIONS = ['voided', 'returned_to_queue', 'fixed_continue', 'standard_clarified', 'routed_to_support', 'no_action'] as const;
export type ReportResolution = (typeof REPORT_RESOLUTIONS)[number];

export interface CategoryRule {
  /** Primary route (stored on the report). */
  readonly route: ReportRoute;
  /** Routes also notified (delivery lead on harmful content and personal data, 15 §2.2). */
  readonly alsoNotify: readonly ReportRoute[];
  readonly defaultHandling: BriefHandling;
  /** Handlings the practitioner may choose instead ("What should happen to this brief?"). */
  readonly choosable: readonly BriefHandling[];
  readonly descriptionRequired: boolean;
  readonly clauseRequired: boolean;
  /** One tap: sent on confirm with a single "Send and step away"; content hidden on tile selection. */
  readonly oneTap: boolean;
}

/** The W-08 table (15 §4.8). */
export const CATEGORY_RULES: Readonly<Record<ReportCategory, CategoryRule>> = {
  broken_content: { route: 'delivery_lead', alsoNotify: [], defaultHandling: 'set_aside', choosable: ['set_aside'], descriptionRequired: false, clauseRequired: false, oneTap: false },
  identical_or_empty: { route: 'delivery_lead', alsoNotify: [], defaultHandling: 'set_aside', choosable: ['set_aside'], descriptionRequired: false, clauseRequired: false, oneTap: false },
  unclear_standard: { route: 'standards_author', alsoNotify: [], defaultHandling: 'keep_working', choosable: ['keep_working', 'set_aside'], descriptionRequired: true, clauseRequired: true, oneTap: false },
  outside_field_or_conflict: { route: 'delivery_lead', alsoNotify: [], defaultHandling: 'released', choosable: ['released'], descriptionRequired: false, clauseRequired: false, oneTap: true },
  harmful_content: { route: 'welfare', alsoNotify: ['delivery_lead'], defaultHandling: 'hidden_and_held', choosable: ['hidden_and_held'], descriptionRequired: false, clauseRequired: false, oneTap: true },
  personal_data: { route: 'security', alsoNotify: ['delivery_lead'], defaultHandling: 'hidden_and_held', choosable: ['hidden_and_held'], descriptionRequired: false, clauseRequired: false, oneTap: false },
  technical: { route: 'support', alsoNotify: [], defaultHandling: 'keep_working', choosable: ['keep_working', 'set_aside'], descriptionRequired: false, clauseRequired: false, oneTap: false },
  accessibility: { route: 'delivery_lead', alsoNotify: ['support'], defaultHandling: 'set_aside', choosable: ['set_aside'], descriptionRequired: false, clauseRequired: false, oneTap: false },
  other: { route: 'delivery_lead', alsoNotify: [], defaultHandling: 'keep_working', choosable: ['keep_working', 'set_aside'], descriptionRequired: true, clauseRequired: false, oneTap: false },
};

/** "≥ 10 words" (15 §2.2 `description`, W-08 step 2): words are runs of non-space characters. */
export const MIN_DESCRIPTION_WORDS = 10;

export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/u).length;
}

export type ReportCheck =
  | { ok: true; handling: BriefHandling }
  | { ok: false; reason: 'DESCRIPTION_REQUIRED' | 'CLAUSE_REQUIRED' | 'HANDLING_NOT_ALLOWED' };

/** Validates a report and settles its brief handling (the default when none is chosen). */
export function checkReport(input: { category: ReportCategory; description: string | null; clauseId: string | null; handling: BriefHandling | null }): ReportCheck {
  const rule = CATEGORY_RULES[input.category];
  if (rule.descriptionRequired && wordCount(input.description ?? '') < MIN_DESCRIPTION_WORDS) return { ok: false, reason: 'DESCRIPTION_REQUIRED' };
  if (rule.clauseRequired && input.clauseId === null) return { ok: false, reason: 'CLAUSE_REQUIRED' };
  const handling = input.handling ?? rule.defaultHandling;
  if (!rule.choosable.includes(handling)) return { ok: false, reason: 'HANDLING_NOT_ALLOWED' };
  return { ok: true, handling };
}

/**
 * What a report does to the brief (§3.3, §4.8). Only an author's in-progress brief moves; a Referee's report (W-05)
 * never moves the author's brief.
 */
export function briefTargetFor(handling: BriefHandling): { status: BriefStatus; returnCause?: 'problem_resolved' } | null {
  switch (handling) {
    case 'keep_working':
      return null;
    case 'set_aside':
    case 'hidden_and_held':
      return { status: 'set_aside' };
    case 'released':
      return { status: 'returned', returnCause: 'problem_resolved' };
  }
}

/** The brief transition a resolution applies to a set-aside brief (§3.3). */
export function briefTargetForResolution(resolution: ReportResolution): { status: BriefStatus; returnCause?: 'problem_resolved' } | null {
  switch (resolution) {
    case 'voided':
      return { status: 'voided' };
    case 'returned_to_queue':
      return { status: 'returned', returnCause: 'problem_resolved' };
    default:
      // `fixed_continue` leaves the brief set aside with a fresh reservation; OpenBrief then reopens it with a new
      // session (seq + 1), so the reopening is the practitioner's act and its time starts when they return.
      return null;
  }
}

/** Staff role that works each route (the route queue, A-07, A-23 and the support desk). */
export const ROUTE_ROLE: Readonly<Record<ReportRoute, string>> = {
  delivery_lead: 'delivery_lead',
  standards_author: 'standards_author',
  welfare: 'welfare_lead',
  support: 'support_agent',
  security: 'security_admin',
};
