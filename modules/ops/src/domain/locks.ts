/**
 * Protective locks (25 §3.5, §4.5; OTS-7; integration round 4 ruling). A lock protects the practitioner: it is
 * applied by a person (the practitioner themself or T&S staff on a takeover signal, never a rule or job), it never
 * creates a restriction, never changes Standing and never withholds pay owed. Pure.
 */
import type { ActorContext } from '@pantheons/kernel';

export const RECOVERY_REQUIREMENTS = ['reverify_identity', 'reset_mfa', 'confirm_payout_method'] as const;
export type RecoveryRequirement = (typeof RECOVERY_REQUIREMENTS)[number];

export type LockTrigger = 'self_report' | 'staff_confirmed_takeover';

export type ApplyCheck = { readonly ok: true } | { readonly ok: false; readonly error: 'automatedLockForbidden' | 'forbidden' };

/** Who may apply which trigger (25 §5.1 `ApplyProtectiveLock`; AP4). */
export function mayApplyLock(actor: ActorContext, trigger: LockTrigger, ownPractitionerId: string | null, practitionerId: string): ApplyCheck {
  if (actor.kind === 'system' || actor.kind === 'api_key' || actor.kind === 'anonymous') return { ok: false, error: 'automatedLockForbidden' };
  if (trigger === 'self_report') return actor.kind === 'practitioner' && ownPractitionerId === practitionerId ? { ok: true } : { ok: false, error: 'forbidden' };
  const roles = actor.staffRoles ?? [];
  return actor.kind === 'staff' && (roles.includes('ts_investigator') || roles.includes('ts_lead')) ? { ok: true } : { ok: false, error: 'forbidden' };
}

/** Recovery requirements that are still unmet (each read from its owner: 11 identity, 10 MFA, 17 payout). */
export function unmetRequirements(required: readonly string[], met: Readonly<Record<string, boolean | null>>): string[] {
  return required.filter((r) => met[r] !== true);
}

/**
 * The integration round 4 ruling as a predicate the tests call: no lock path names a restriction kind. Ops calls
 * `standing.impose_restriction` from one place only (ApproveRestriction) with kind `interim` or `final`.
 */
export const RESTRICTION_KINDS_OPS_MAY_IMPOSE = ['interim', 'final'] as const;
