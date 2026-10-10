/**
 * The A-29 and L-21 read models (10 §5.2, §9): access requests, the quarterly review, the roles matrix, and
 * IAM's part of the E-49 export.
 */
import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import { ExportPractitionerData, GetAccessReview, GetRolesMatrix, ListAccessRequests } from '@pantheons/contracts/iam';
import { needsTwoPeople } from '../domain/staff-access';
import { listRolePermissions } from '../infra/lab-access-repo';
import { readExportPart } from '../infra/privacy-repo';
import { listAccessReviews, findStaffMemberByUser, listOpenAccessRequests, findStaffRole, findStaffMember } from '../infra/staff-access-repo';
import { sqlOf } from '@pantheons/db';

/**
 * iam.ListAccessRequests (A-29 Requests tab, A-01 count). RLS shows a requester their own and an approver
 * (`staff_access:approve`) all of them, so an ordinary staff session sees only what it asked for.
 */
export const listAccessRequests = defineQuery(ListAccessRequests, {
  authorize: (actor) => actor.kind === 'staff' || isSystem(actor),
  handler: async (ctx, input) => {
    const requests = await listOpenAccessRequests(ctx.tx, input.limit);
    const out = [];
    for (const r of requests) {
      const role = await findStaffRole(ctx.tx, r.roleCode);
      const requester = await findStaffMember(ctx.tx, r.requesterStaffMemberId);
      const firstApprover = r.firstApproverStaffMemberId === null ? null : await findStaffMember(ctx.tx, r.firstApproverStaffMemberId);
      out.push({
        requestId: r.requestId,
        requesterStaffMemberId: r.requesterStaffMemberId,
        requesterName: requester?.displayName ?? null,
        roleCode: r.roleCode,
        roleName: role?.name ?? r.roleCode,
        clientScope: r.clientScope,
        clientCount: r.clientLabOrgIds.length,
        fieldScope: r.fieldScope,
        requestedDays: r.requestedDays,
        justification: r.justification,
        justificationRef: r.justificationRef,
        status: r.status,
        firstApproverName: firstApprover?.displayName ?? null,
        needsTwoPeople: role === null ? true : needsTwoPeople(role.permissions, role.isTwoPersonGrant),
        expiresAt: r.expiresAt,
      });
    }
    return ok({ requests: out });
  },
});

/** iam.GetAccessReview (A-29 Reviews tab): the quarters, their progress, and the reviewer's own items. */
export const getAccessReview = defineQuery(GetAccessReview, {
  authorize: (actor) => actor.kind === 'staff' || isSystem(actor),
  handler: async (ctx, input) => {
    const reviews = await listAccessReviews(ctx.tx, 8);
    const filtered = input.periodLabel === undefined ? reviews : reviews.filter((r) => r.periodLabel === input.periodLabel);
    const me = ctx.actor.userId === null ? null : await findStaffMemberByUser(ctx.tx, ctx.actor.userId);
    const myItems =
      me === null
        ? []
        : (
            await sqlOf(ctx.tx)<
              { id: string; access_grant_id: string; display_name: string | null; role_code: string; expires_at: Date; outcome: 'pending' | 'confirmed' | 'revoked' | 'lapsed'; due_at: Date }[]
            >`
              select i.id, i.access_grant_id, sm.display_name, r.code as role_code, g.expires_at, i.outcome, ar.due_at
                from iam.access_review_items i
                join iam.access_reviews ar on ar.id = i.access_review_id
                join iam.access_grants g on g.id = i.access_grant_id
                join iam.roles r on r.id = g.role_id
                left join iam.staff_members sm on sm.id = g.staff_member_id
               where i.reviewer_staff_member_id = ${me.staffMemberId}
               order by i.outcome = 'pending' desc, ar.due_at
               limit 200`
          ).map((r) => ({
            itemId: r.id,
            accessGrantId: r.access_grant_id,
            granteeName: r.display_name,
            roleCode: r.role_code,
            expiresAt: r.expires_at.toISOString(),
            outcome: r.outcome,
            dueAt: r.due_at.toISOString(),
          }));
    return ok({ reviews: filtered, myItems });
  },
});

/**
 * iam.GetRolesMatrix (L-21 and A-29): rendered from the seeded catalogue, never from hand-written copy, so
 * the matrix a lab reads is the matrix the database enforces.
 */
export const getRolesMatrix = defineQuery(GetRolesMatrix, {
  authorize: (actor) => actor.kind !== 'anonymous',
  handler: async (ctx, input) => {
    const roles = await listRolePermissions(ctx.tx, input.actorKind);
    const permissions = [...new Set(roles.flatMap((r) => r.permissions))].sort();
    return ok({ roles, permissions });
  },
});

/** iam.ExportPractitionerData (`34` §9.4): IAM's part of the archive. System only, called by the workflow. */
export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const part = await readExportPart(ctx.tx, input.practitionerId);
    return ok({ module: 'iam' as const, schemaVersion: 1 as const, parts: part.parts, fileIds: part.fileIds });
  },
});
