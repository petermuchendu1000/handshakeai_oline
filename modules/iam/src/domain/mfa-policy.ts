/**
 * Required MFA (10 §4.2 item 3, 35 R-080): every staff session; lab roles with `requires_mfa` or an org policy
 * requiring it; practitioners on Restricted-tier engagements or holding a Referee qualification. Everyone else is
 * nudged. The requirement applies from the next sign-in and never mid-brief (S-04). D-12 may widen, never narrow.
 * Pure: the facts are read by the query and passed in.
 */
export type MfaRequirement = 'required' | 'nudged';
export type MfaRequirementReason = 'staff' | 'lab_role' | 'lab_org_policy' | 'restricted_engagement' | 'referee' | null;

export interface MfaFacts {
  readonly actorKind: 'practitioner' | 'lab_member' | 'staff';
  readonly labRoleRequiresMfa?: boolean;
  readonly labOrgRequiresMfa?: boolean;
  readonly hasRestrictedEngagement?: boolean;
  readonly isReferee?: boolean;
}

export function mfaRequirement(facts: MfaFacts): { requirement: MfaRequirement; reason: MfaRequirementReason } {
  if (facts.actorKind === 'staff') return { requirement: 'required', reason: 'staff' };
  if (facts.actorKind === 'lab_member') {
    if (facts.labRoleRequiresMfa) return { requirement: 'required', reason: 'lab_role' };
    if (facts.labOrgRequiresMfa) return { requirement: 'required', reason: 'lab_org_policy' };
    return { requirement: 'nudged', reason: null };
  }
  if (facts.hasRestrictedEngagement) return { requirement: 'required', reason: 'restricted_engagement' };
  if (facts.isReferee) return { requirement: 'required', reason: 'referee' };
  return { requirement: 'nudged', reason: null };
}
