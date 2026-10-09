/**
 * Lab issues routed through Referees (16 §3.13, §4.11; C20, AP12). The lab never addresses a practitioner: a
 * pseudonym only routes the issue to a Referee assigned to the project; systematic issues go to the delivery lead and
 * unclear Standards to a Standards Author.
 */
export const LAB_ISSUE_CATEGORIES = ['standard_unclear', 'systematic_error', 'item_level_error', 'content_problem', 'delivery_format'] as const;
export type LabIssueCategory = (typeof LAB_ISSUE_CATEGORIES)[number];
export const RESOLUTION_TYPES = ['standard_clarified', 'items_reworked', 'practitioner_feedback_given', 'no_change_explained', 'escalated'] as const;
export type ResolutionType = (typeof RESOLUTION_TYPES)[number];

export type Owner =
  | { readonly kind: 'referee'; readonly practitionerId: string }
  | { readonly kind: 'standards_author'; readonly practitionerId: string }
  | { readonly kind: 'delivery_lead'; readonly userId: string };

export interface RoutingFacts {
  readonly category: LabIssueCategory;
  readonly aboutOnePractitioner: boolean;
  /** Referees assigned to the project, preferably not reviewers of the affected submissions (first wins). */
  readonly projectRefereeIds: readonly string[];
  readonly reviewersOfAffected: ReadonlySet<string>;
  readonly standardsAuthorIds: readonly string[];
  readonly deliveryLeadUserId: string | null;
}

/** Routing (16 §4.11): no Referee assigned → delivery lead owns the issue. */
export function routeLabIssue(f: RoutingFacts): Owner | null {
  if (f.category === 'standard_unclear' && f.standardsAuthorIds[0]) return { kind: 'standards_author', practitionerId: f.standardsAuthorIds[0] };
  if (f.aboutOnePractitioner || f.category === 'item_level_error' || f.category === 'content_problem') {
    const fresh = f.projectRefereeIds.find((id) => !f.reviewersOfAffected.has(id)) ?? f.projectRefereeIds[0];
    if (fresh) return { kind: 'referee', practitionerId: fresh };
  }
  return f.deliveryLeadUserId ? { kind: 'delivery_lead', userId: f.deliveryLeadUserId } : null;
}

export interface ResolutionInput {
  readonly resolutionType: ResolutionType;
  readonly reworkedItemCount: number | null;
  readonly resolutionStandardVersionId: string | null;
}

/** `items_reworked` needs a count; `standard_clarified` needs a Standard version (QUALITY.RESOLUTION_INCOMPLETE). */
export function resolutionComplete(r: ResolutionInput): boolean {
  if (r.resolutionType === 'items_reworked') return (r.reworkedItemCount ?? 0) >= 1;
  if (r.resolutionType === 'standard_clarified') return r.resolutionStandardVersionId !== null;
  return true;
}

/** Owner role label the lab sees (L-14: roles, never names). */
export function ownerRoleLabel(kind: Owner['kind']): 'referee' | 'delivery_lead' | 'standards_author' {
  return kind;
}
