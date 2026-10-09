/**
 * iam.ListStaffGrants (10 §5.2; A-29 thin: people and grants). Staff only; RLS decides the rows: every staff
 * session sees the staff directory and its own grants, and `staff_access:read` (an aal2 grant) sees all grants.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { listStaffMembers, listVisibleGrants } from '../infra/grants-repo';
import { ListStaffGrants } from '@pantheons/contracts/iam';

export const listStaffGrants = defineQuery(ListStaffGrants, {
  authorize: (actor) => actor.kind === 'staff',
  handler: async (ctx, input) =>
    ok({ staff: await listStaffMembers(ctx.tx, input.limit), grants: await listVisibleGrants(ctx.tx, input.limit, ctx.now) }),
});
