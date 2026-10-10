/**
 * iam.ListStaffWithRole (10, added in build for 19's A-12 deciders and letter assigners): the same
 * eligibility rules as `ListEligibleStaff`, narrowed to one role and optionally one field, returning ids and
 * field qualifications only.
 */
import { defineQuery, isStaff, isSystem, ok } from '@pantheons/kernel';
import { ListStaffWithRole } from '@pantheons/contracts/iam';
import { listStaffWithRole } from '../infra/staff-directory-repo';

export const listStaffWithRoleQuery = defineQuery(ListStaffWithRole, {
  authorize: (actor) => isSystem(actor) || isStaff(actor),
  handler: async (ctx, input) => {
    const rows = await listStaffWithRole(ctx.tx, input.role, input.fieldId ?? null);
    return ok(rows.map((r) => ({ userId: r.userId, staffMemberId: r.staffMemberId, fieldIds: [...r.fieldIds] })));
  },
});
