/**
 * iam.ListDeclaredConflicts (10 §5.2; 35 R-085): declarations still in force, either by a declarer
 * (`userId`) or about a subject (`practitionerId`, `subjectUserId`, `subjectLabOrgId`). Kinds and subjects
 * only — the declarer's note never leaves 10, and is never shown to the subject (10 §2.2).
 */
import { defineQuery, isStaff, isSystem, ok } from '@pantheons/kernel';
import { ListDeclaredConflicts } from '@pantheons/contracts/iam';
import { listDeclaredConflicts } from '../infra/staff-directory-repo';

export const listDeclaredConflictsQuery = defineQuery(ListDeclaredConflicts, {
  // The helper behind this query is `security definer`, so the actor check is the whole gate: a person who is
  // neither system nor staff may ask only "what have I declared", with no subject filter attached (E-45).
  authorize: (actor, input) => {
    const asked = [input.userId, input.practitionerId, input.subjectUserId, input.subjectLabOrgId].filter((v) => v !== undefined);
    if (asked.length === 0) return false;
    if (isSystem(actor) || isStaff(actor)) return true;
    return asked.length === 1 && input.userId !== undefined && input.userId === actor.userId;
  },
  handler: async (ctx, input) => ok([...(await listDeclaredConflicts(ctx.tx, input))]),
});
