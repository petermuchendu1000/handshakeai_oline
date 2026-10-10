/**
 * iam.ListEligibleStaff (10 §5.2, §6.1): the staff a two-person rule or a staff alert may pick. Used by 18
 * (`AssignAppealReviewer`), 14 (approver check), 16, 12, 22 (staff alerts) and 24 (advocate exclusions).
 *
 * Eligibility is strict because a wrong answer breaks a commitment control (C16, `35` R-087):
 *   · the staff member is `active` and their account is not deleted;
 *   · they have an **active, non-break-glass, non-superseded, non-revoked** grant of the role (or of a role
 *     holding the permission) — break-glass access never makes someone an eligible approver;
 *   · the grant's client and field scopes cover the tenant and field in scope;
 *   · the account has an enrolled MFA factor, because staff permissions never apply below `aal2` (I-10-05),
 *     so someone who cannot reach `aal2` could never exercise the grant;
 *   · separation of duties: the caller's `excludeUserIds` and `excludeTeams`, the subject themselves, and
 *     anyone holding a declared conflict still in force about the subject or the tenant (Ops §0.5).
 *
 * Callers must treat an empty list as "no eligible person", which is the fail-closed answer for a two-person
 * rule (A-27 keeps the commitment `not_claimable` until two eligible humans exist, D-73).
 */
import { defineQuery, isStaff, isSystem, ok } from '@pantheons/kernel';
import { ListEligibleStaff } from '@pantheons/contracts/iam';
import { listEligibleStaff } from '../infra/staff-directory-repo';

export const listEligibleStaffQuery = defineQuery(ListEligibleStaff, {
  // System callers (subscribers, jobs, other modules' commands) and staff sessions (A-24, A-14 pickers).
  authorize: (actor, input) => (isSystem(actor) || isStaff(actor)) && (input.role !== undefined || input.permission !== undefined),
  handler: async (ctx, input) => {
    const staff = await listEligibleStaff(ctx.tx, input);
    return ok({
      staff: staff.map((s) => ({
        userId: s.userId,
        staffMemberId: s.staffMemberId,
        // Staff display names are one field; 22's greeting uses the first word of it (no separate given name).
        firstName: s.displayName.split(' ')[0] ?? null,
        displayName: s.displayName,
        team: s.team,
        isExternal: s.isExternal,
        roleCodes: [...s.roleCodes],
        fieldIds: [...s.fieldIds],
        mfaEnrolled: s.mfaEnrolled,
      })),
      users: staff.map((s) => ({ userId: s.userId })),
    });
  },
});
