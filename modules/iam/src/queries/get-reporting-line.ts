/**
 * iam.GetReportingLine (10 §5.2; 35 R-085): the manager chain of a staff member, nearest first, so 18's
 * `ComputeConflictExclusions` can apply the rule "nobody reviews a decision their own manager made" and 16
 * and 19 can exclude a reviewer's line from their assignments.
 */
import { defineQuery, fail, isStaff, isSystem, ok } from '@pantheons/kernel';
import { GetReportingLine } from '@pantheons/contracts/iam';
import { IAM_ERRORS } from '../domain/errors';
import { readReportingLine } from '../infra/staff-directory-repo';

export const getReportingLine = defineQuery(GetReportingLine, {
  authorize: (actor, input) => (isSystem(actor) || isStaff(actor)) && (input.userId !== undefined || input.staffMemberId !== undefined),
  handler: async (ctx, input) => {
    const line = await readReportingLine(ctx.tx, input);
    // Not a staff member: an empty chain is the correct, fail-safe answer (no manager to exclude), and the
    // caller still learns which user it asked about.
    if (line === null) {
      if (input.userId === undefined) return fail(IAM_ERRORS.notFound);
      return ok({ userId: input.userId, staffMemberId: null, managerUserIds: [], managerStaffMemberIds: [] });
    }
    return ok({
      userId: line.userId,
      staffMemberId: line.staffMemberId,
      managerUserIds: [...line.managerUserIds],
      managerStaffMemberIds: [...line.managerStaffMemberIds],
    });
  },
});
