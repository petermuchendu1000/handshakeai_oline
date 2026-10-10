/**
 * Consent rules (23 §3.4, §4.6; C11, C13, C21; invariant CNT-6). Pure.
 *
 * Revocation is read-time only for other modules (23 §5.3 note, Q-CNT-13): 19 and 25 have no handler. 23 itself
 * withdraws the dependent document versions, retires their documents `gone` and withdraws the media assets inside
 * `RevokeConsent`, so the site stops serving the content immediately; the owner then has until
 * `withdrawal_due_at` (= `revoked_at + content.consent_withdrawal_days`) to remove copies outside the site.
 */
import type { ConsentType } from '@pantheons/contracts/content';

export const LAB_CONSENT_TYPES: readonly ConsentType[] = ['case_study_naming', 'client_logo', 'client_quote'];
export const PRACTITIONER_CONSENT_TYPES: readonly ConsentType[] = [
  'named_to_client', 'monitoring_policy_ack', 'named_credit_research', 'named_credit_case', 'open_door_press',
];
export const PERSON_STORY_CONSENT_TYPES: readonly ConsentType[] = ['story_portrait', 'story_quote', 'story_video'];

export type SubjectKind = 'practitioner' | 'lab_org' | 'external_person';

/** Mirrors `ck_consents__type_subject`: which subject kinds a consent type is about. */
export function subjectKindsFor(consentType: ConsentType): readonly SubjectKind[] {
  if (LAB_CONSENT_TYPES.includes(consentType)) return ['lab_org'];
  if (PRACTITIONER_CONSENT_TYPES.includes(consentType)) return ['practitioner'];
  return ['practitioner', 'external_person'];
}

export type ConsentGrant = {
  readonly consentType: ConsentType;
  readonly subjectKind: SubjectKind;
  readonly practitionerId: string | null;
  readonly labOrgId: string | null;
  readonly scope: Readonly<Record<string, unknown>>;
  readonly evidenceFileId: string | null;
  readonly grantedVia: 'in_app' | 'signed_form' | 'email_confirmation' | 'lab_admin_in_portal';
};

export type GrantCheck = { readonly ok: true } | { readonly ok: false; readonly reason: GrantRefusal };
export type GrantRefusal = 'subject_kind_not_allowed' | 'subject_id_missing' | 'subject_id_unexpected' | 'evidence_required' | 'named_to_client_scope_required';

/**
 * The checks the command makes before the row is written, so a refusal is an error result rather than a constraint
 * violation: subject shape, the external-person evidence rule (§5.1 `CONTENT.CONSENT_EVIDENCE_REQUIRED`) and the
 * per-client scope `named_to_client` carries (35 R-161).
 */
export function checkGrant(grant: ConsentGrant): GrantCheck {
  if (!subjectKindsFor(grant.consentType).includes(grant.subjectKind)) return { ok: false, reason: 'subject_kind_not_allowed' };
  if (grant.subjectKind === 'practitioner') {
    if (grant.practitionerId === null) return { ok: false, reason: 'subject_id_missing' };
    if (grant.labOrgId !== null) return { ok: false, reason: 'subject_id_unexpected' };
  }
  if (grant.subjectKind === 'lab_org') {
    if (grant.labOrgId === null) return { ok: false, reason: 'subject_id_missing' };
    if (grant.practitionerId !== null) return { ok: false, reason: 'subject_id_unexpected' };
  }
  if (grant.subjectKind === 'external_person') {
    if (grant.practitionerId !== null || grant.labOrgId !== null) return { ok: false, reason: 'subject_id_unexpected' };
    if (grant.evidenceFileId === null) return { ok: false, reason: 'evidence_required' };
  }
  if (grant.consentType === 'named_to_client' && typeof grant.scope['lab_org_id'] !== 'string') {
    return { ok: false, reason: 'named_to_client_scope_required' };
  }
  return { ok: true };
}

/** `withdrawal_due_at` (§2.2): the published window a revocation must complete inside (M-14 "no questions asked"). */
export function withdrawalDueAt(revokedAtIso: string, withdrawalDays: number): string {
  return new Date(new Date(revokedAtIso).getTime() + withdrawalDays * 86_400_000).toISOString();
}

/** The −14-day warning the expiry job sends before a consent expires (§3.4). */
export function expiryWarningOn(expiresOn: string, warningDays: number): string {
  const d = new Date(`${expiresOn}T00:00:00Z`);
  return new Date(d.getTime() - warningDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * A consent that still permits publication at read time. Revocation and expiry are read-time facts for every
 * consumer (Q-CNT-13), so this is the single predicate every read uses.
 */
export function isActiveAt(consent: { readonly status: string; readonly expiresOn: string | null }, today: string): boolean {
  if (consent.status !== 'active') return false;
  return consent.expiresOn === null || consent.expiresOn >= today;
}

/** Only the subject revokes without a reason; staff do it on the subject's written request (§6.1). */
export function canRevoke(actor: { kind: string; practitionerId?: string | undefined; labOrgId?: string | undefined; staffRoles?: readonly string[] | undefined }, consent: { practitionerId: string | null; labOrgId: string | null }): boolean {
  if (actor.kind === 'practitioner') return consent.practitionerId !== null && consent.practitionerId === actor.practitionerId;
  if (actor.kind === 'lab_member') return consent.labOrgId !== null && consent.labOrgId === actor.labOrgId;
  if (actor.kind === 'staff') return (actor.staffRoles ?? []).includes('comms_editor');
  return actor.kind === 'system';
}
