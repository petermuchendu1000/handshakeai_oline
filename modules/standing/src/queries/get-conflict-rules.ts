import { GetConflictRules } from '@pantheons/contracts/standing';
import { defineQuery, ok } from '@pantheons/kernel';
import { CONFLICT_RULES } from '../domain/conflicts';

/** `GetConflictRules()` (18 §4.4 step 0; 35 R-085): pure rules for modules with their own exclusion lists. */
export const getConflictRules = defineQuery(GetConflictRules, {
  authorize: (actor) => actor.kind === 'system' || actor.kind === 'staff',
  handler: async () => ok({ rules: CONFLICT_RULES.map((r) => ({ rule: r.rule, source: r.source, appliesTo: [...r.appliesTo] })) }),
});
