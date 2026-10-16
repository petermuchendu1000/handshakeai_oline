/**
 * The rule behind `iam.CheckPermission` (10 §5.2), pure: facts in, an answer out. No I/O, no clock.
 *
 * `allowed` is **never decided here**. It is whatever `app.staff_can` / `app.has_lab_permission` answered, so
 * the query can never drift from the RLS policies it is supposed to mirror — the one failure mode that would
 * make this query dangerous (a page that shows a control the database then refuses, or worse, the other way
 * round). What this file decides is only **which requirement is missing**, so a caller can say something
 * useful: offer a step-up, send the person to the right tenant, or say plainly that the access is not theirs.
 *
 * Data minimisation (principle 4): every fact is a boolean about the **caller's own** access. No role code, no
 * grant id, no tenant name, no other person's anything ever enters or leaves this function.
 */

export type PermissionGap =
  | 'none'
  | 'not_signed_in'
  | 'wrong_actor_kind'
  | 'permission'
  | 'client_scope'
  | 'field_scope'
  | 'project_scope'
  | 'wrong_tenant'
  | 'aal2';

export interface PermissionFacts {
  /** The kernel's `ActorKind` (00 §5.1). `system` never reaches here: the query answers it before the probe. */
  readonly actorKind: 'anonymous' | 'practitioner' | 'lab_member' | 'staff' | 'api_key' | 'system';
  /** What the RLS helper answered for the exact question asked. */
  readonly allowed: boolean;
  /** A live grant or membership whose role carries the permission, ignoring assurance and scope. */
  readonly permissionHeld: boolean;
  /** Staff: the grant's client scope covers the tenant asked about. True when no tenant was named. */
  readonly clientScopeCovers: boolean;
  /** Staff: the grant's field scope covers the field asked about. True when no field was named. */
  readonly fieldScopeCovers: boolean;
  /**
   * Lab member: the membership's project scope covers the project asked about. True when the membership's
   * scope is `all`, and true for actor kinds that have no project scope. A `selected`-scope membership covers
   * nothing while no project is in context, because `app.has_lab_permission` fails closed there — so this is
   * false rather than true when no project was named, which is the gap the caller can actually act on.
   */
  readonly projectScopeCovers: boolean;
  /** The assurance level this permission needs is the one the session has (`aal2` where MFA is required). */
  readonly assuranceSatisfied: boolean;
  /** Lab member: the session's tenant is the tenant asked about, and a tenant was asked about at all. */
  readonly tenantMatches: boolean;
}

/**
 * Which requirement is missing. The order is the order a caller can act on: everything that cannot be fixed
 * from the browser comes first, and `aal2` — the only gap a person can close themselves, by passing the second
 * step — is reported last, so "step up and you are in" is only ever said when it is true.
 */
export function permissionGap(facts: PermissionFacts): PermissionGap {
  if (facts.allowed) return 'none';
  if (facts.actorKind === 'anonymous') return 'not_signed_in';
  if (facts.actorKind === 'practitioner' || facts.actorKind === 'api_key') return 'wrong_actor_kind';
  if (facts.actorKind === 'lab_member' && !facts.tenantMatches) return 'wrong_tenant';
  if (!facts.permissionHeld) return 'permission';
  if (!facts.clientScopeCovers) return 'client_scope';
  if (!facts.fieldScopeCovers) return 'field_scope';
  if (!facts.projectScopeCovers) return 'project_scope';
  if (!facts.assuranceSatisfied) return 'aal2';
  // Every requirement we can name is satisfied and the database still said no: report the permission itself
  // rather than inventing a reason. Fail closed, and never claim a step-up would help (AP11).
  return 'permission';
}
