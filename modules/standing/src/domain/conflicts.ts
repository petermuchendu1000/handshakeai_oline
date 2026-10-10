/**
 * Conflict-exclusion rules (18 §4.4 step 1, blueprint Ops §0.5; 35 R-085). Pure: the rule catalogue other modules
 * read through `GetConflictRules`, and the computation of exclusions from facts the owners supply.
 */
export const CONFLICT_RULES = [
  { rule: 'is_subject', source: 'the case subject', appliesTo: ['account_review', 'appeal', 'promotion_application', 'challenge'] },
  { rule: 'made_or_approved_original_dr', source: 'standing.decision_records (actor or second approver of the decision under review)', appliesTo: ['account_review', 'appeal'] },
  { rule: 'made_or_approved_related_dr', source: 'standing.decision_records on the same case or the T&S case that opened it', appliesTo: ['account_review', 'appeal'] },
  { rule: 'investigated_ts_case', source: 'ops.GetCase participants', appliesTo: ['account_review', 'appeal'] },
  { rule: 'current_referee_or_panel_lead', source: 'quality.ListRefereeRelationships, staffing.GetStaffing', appliesTo: ['appeal', 'promotion_application', 'challenge'] },
  { rule: 'requesting_delivery_lead', source: 'the ending notice or case', appliesTo: ['appeal'] },
  { rule: 'reports_to_original_decider', source: 'iam.GetReportingLine', appliesTo: ['account_review', 'appeal'] },
  { rule: 'declared_conflict', source: 'iam.ListDeclaredConflicts', appliesTo: ['account_review', 'appeal', 'promotion_application', 'challenge'] },
  { rule: 'practitioner_advocate_for_subject', source: 'app.is_advocate_for (support advocate assignment, D-49)', appliesTo: ['account_review', 'appeal'] },
  { rule: 'decided_earlier_level', source: 'standing.appeal_decisions of the parent appeal', appliesTo: ['appeal'] },
] as const;

export type ConflictRule = (typeof CONFLICT_RULES)[number]['rule'];

export interface ExclusionFact {
  readonly userId: string;
  readonly rule: ConflictRule;
  readonly sourceRefType?: string;
  readonly sourceRefId?: string;
}

/** Exclusions only grow: the union of the facts with what is already recorded, keyed by (user, rule). */
export function newExclusions(existing: readonly { userId: string; rule: string }[], facts: readonly ExclusionFact[]): ExclusionFact[] {
  const seen = new Set(existing.map((e) => `${e.userId}:${e.rule}`));
  const out: ExclusionFact[] = [];
  for (const f of facts) {
    const key = `${f.userId}:${f.rule}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

/** Whether a user is excluded from any of the given exclusion sets (appeal and its account review). */
export function isExcluded(userId: string, ...sets: readonly (readonly { userId: string }[])[]): boolean {
  return sets.some((s) => s.some((e) => e.userId === userId));
}
