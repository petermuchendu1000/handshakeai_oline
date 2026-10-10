/**
 * iam.ListLabMembers (10 §5.2; L-21 "People", and 22 addressing a tenant's admins). Visibility is RLS: a lab
 * session needs `members:read` on that org, a staff session needs `lab_members:read` covering it, and a
 * system caller reads through `<table>__select__system`. Addresses are masked, never returned in full.
 */
import { defineQuery, isStaff, isSystem, ok } from '@pantheons/kernel';
import { ListLabMembers } from '@pantheons/contracts/iam';
import { listLabInvitations, listLabMembers } from '../infra/directory-repo';

export const listLabMembersQuery = defineQuery(ListLabMembers, {
  authorize: (actor) => isSystem(actor) || isStaff(actor) || actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const [members, invitations] = await Promise.all([
      listLabMembers(ctx.tx, input.labOrgId, input.roles ?? null),
      listLabInvitations(ctx.tx, input.labOrgId),
    ]);
    return ok({
      members: members.map((m) => ({ ...m, projectIds: [...m.projectIds] })),
      invitations: [...invitations],
    });
  },
});
