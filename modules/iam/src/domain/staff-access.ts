/**
 * The staff-access rules (10 §2.2, §4.5, §5.1; C16, I-10-02, I-10-03), pure. These are the rules A-27 points
 * at when it says C16 is claimable, so they live in one readable file with no I/O.
 *
 *   · every grant expires — there is no permanent option (I-10-02);
 *   · anything above reading needs two distinct people, neither of them the grantee (I-10-03);
 *   · client scope `all` is only for roles that read nothing but masked data, or for `security_admin`
 *     (`IAM.SCOPE_TOO_BROAD`);
 *   · an approval may **narrow** a request, never widen it (`IAM.WIDEN_NOT_ALLOWED`).
 */

export type Scope = 'all' | 'listed';

export interface ScopeRequest {
  readonly clientScope: Scope;
  readonly clientLabOrgIds: readonly string[];
  readonly fieldScope: Scope;
  readonly fieldIds: readonly string[];
  readonly days: number;
}

/** The verbs that make a grant "above read" and therefore two-person (10 §2.2 `is_two_person_grant`). */
export const READ_ONLY_VERBS = ['read', 'read_masked'] as const;

export function isReadOnlyPermission(code: string): boolean {
  const verb = code.split(':')[1] ?? '';
  return (READ_ONLY_VERBS as readonly string[]).includes(verb);
}

/** A role needs two people when any of its permissions is above `read`/`read_masked` (10 §2.2). */
export function needsTwoPeople(permissions: readonly string[], roleFlag: boolean): boolean {
  return roleFlag || permissions.some((p) => !isReadOnlyPermission(p));
}

/**
 * Permissions that make a grant too powerful to hold across every client at once (10 §4.5 item 2): reading
 * tenant content, revealing a person's details from an account, or deciding. A role holding any of them must
 * list its tenants (A-29 "per-client segregation").
 *
 * `support:reveal_pii` is deliberately not on this list: it reveals the details of the person who wrote a
 * support ticket (24's own data), not a tenant's, which is why 10 §4.5 item 2 names `support_agent` as a role
 * that may legitimately hold client scope `all` "for routing". `accounts:reveal_pii` — 10's own contact
 * points — is on it. [decided in build: the doc names the rule, not the permission codes.]
 */
export const CLIENT_SCOPE_ALL_FORBIDDEN_PERMISSIONS = ['content:read', 'accounts:reveal_pii'] as const;

export function requiresListedClients(permissions: readonly string[]): boolean {
  return permissions.some(
    (p) => (CLIENT_SCOPE_ALL_FORBIDDEN_PERMISSIONS as readonly string[]).includes(p) || (p.split(':')[1] ?? '') === 'decide',
  );
}

export function scopeTooBroad(roleCode: string, permissions: readonly string[], clientScope: Scope): boolean {
  if (clientScope === 'listed') return false;
  if (roleCode === 'security_admin') return false;
  return requiresListedClients(permissions);
}

export function grantTooLong(days: number, maxDays: number): boolean {
  return days <= 0 || days > maxDays;
}

export function breakGlassTooLong(hours: number, maxHours: number): boolean {
  return hours <= 0 || hours > maxHours;
}

/** True when `candidate` is not narrower-or-equal to `requested` (an approver may only narrow). */
export function widensRequest(requested: ScopeRequest, candidate: ScopeRequest): boolean {
  if (candidate.days > requested.days) return true;
  if (requested.clientScope === 'listed') {
    if (candidate.clientScope === 'all') return true;
    if (candidate.clientLabOrgIds.some((id) => !requested.clientLabOrgIds.includes(id))) return true;
  }
  if (requested.fieldScope === 'listed') {
    if (candidate.fieldScope === 'all') return true;
    if (candidate.fieldIds.some((id) => !requested.fieldIds.includes(id))) return true;
  }
  return false;
}

/**
 * The two-person rule for the roles whose decisions must not stay inside one team (Ops §0.5): the second
 * approver's team differs from the first's. The caller passes the role being granted and the two teams.
 */
export const CROSS_TEAM_SECOND_APPROVER_ROLES = ['finance_approver', 'ts_lead', 'appeals_lead', 'security_admin'] as const;

export function needsDifferentTeam(roleCode: string): boolean {
  return (CROSS_TEAM_SECOND_APPROVER_ROLES as readonly string[]).includes(roleCode);
}

export type ApproverRefusal = 'self_grant' | 'same_approver' | 'same_team' | null;

/**
 * Checks one approval. `null` means the approval may proceed; anything else is the reason it may not, which
 * the command maps to `IAM.SELF_GRANT` or `IAM.SAME_APPROVER`.
 */
export function checkApprover(args: {
  readonly granteeStaffMemberId: string;
  readonly approverStaffMemberId: string;
  readonly firstApproverStaffMemberId: string | null;
  readonly roleCode: string;
  readonly approverTeam: string;
  readonly firstApproverTeam: string | null;
}): ApproverRefusal {
  if (args.approverStaffMemberId === args.granteeStaffMemberId) return 'self_grant';
  if (args.firstApproverStaffMemberId !== null && args.firstApproverStaffMemberId === args.approverStaffMemberId) return 'same_approver';
  if (
    args.firstApproverTeam !== null &&
    needsDifferentTeam(args.roleCode) &&
    args.approverTeam === args.firstApproverTeam
  ) {
    return 'same_team';
  }
  return null;
}

/** The derived state of an append-only grant (10 §2.2 "Derived state"). */
export type GrantState = 'scheduled' | 'active' | 'expired' | 'revoked' | 'superseded';

export function grantState(args: {
  readonly startsAt: string;
  readonly expiresAt: string;
  readonly revoked: boolean;
  readonly superseded: boolean;
  readonly now: string;
}): GrantState {
  if (args.revoked) return 'revoked';
  if (args.superseded) return 'superseded';
  const now = Date.parse(args.now);
  if (Date.parse(args.expiresAt) <= now) return 'expired';
  if (Date.parse(args.startsAt) > now) return 'scheduled';
  return 'active';
}
