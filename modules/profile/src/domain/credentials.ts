/**
 * Credentials and their verification (11 §3.3, §4.3, §4.4; C16, C4, C11, D-42). Pure rules: the state machine, the C16
 * evidence rule (PRF-1), the human-only adverse rule (PRF-2), automatic-verification eligibility from a registry
 * match, number normalisation for the duplicate HMAC, and re-check dates.
 */
import { z } from 'zod';

export const CREDENTIAL_STATUSES = ['submitted', 'checking', 'needs_attention', 'verified', 'unverifiable', 'expired', 'withdrawn'] as const;
export type CredentialStatus = (typeof CREDENTIAL_STATUSES)[number];

export const VERIFICATION_METHODS = ['registry_api', 'registry_manual', 'issuer_email', 'document_review'] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

export const VERIFICATION_RESULTS = ['pending', 'verified', 'verified_with_note', 'needs_attention', 'unverifiable', 'expired', 'forgery_referred', 'registry_unavailable'] as const;
export type VerificationResult = (typeof VERIFICATION_RESULTS)[number];

export const ATTENTION_CODES = ['name_mismatch', 'number_not_found', 'status_not_active', 'document_unreadable', 'more_information'] as const;
export type AttentionCode = (typeof ATTENTION_CODES)[number];

export const ATTEMPT_KINDS = ['initial', 'resubmission', 'scheduled_recheck', 'ts_reverification'] as const;
export type AttemptKind = (typeof ATTEMPT_KINDS)[number];

export type EvidenceGrade = 'primary' | 'secondary';

/** Results a staff officer can record at A-04 (forgery has its own two-person commands). */
export const STAFF_RESULTS = ['verified', 'verified_with_note', 'needs_attention', 'unverifiable'] as const;

export type CredentialEvent =
  | { kind: 'start_check' }
  | { kind: 'result'; result: VerificationResult }
  | { kind: 'resolve_attention' }
  | { kind: 'update' }
  | { kind: 'scheduled_recheck' }
  | { kind: 'expire' }
  | { kind: 'withdraw' };

/** 11 §3.3: the credential status after an event, or null when not allowed. */
export function nextCredentialStatus(from: CredentialStatus, event: CredentialEvent): CredentialStatus | null {
  switch (event.kind) {
    case 'start_check':
      return from === 'submitted' ? 'checking' : null;
    case 'result': {
      if (from !== 'checking') return null;
      switch (event.result) {
        case 'verified':
        case 'verified_with_note':
          return 'verified';
        case 'needs_attention':
          return 'needs_attention';
        case 'unverifiable':
          return 'unverifiable';
        case 'expired':
          return 'expired';
        case 'forgery_referred':
        case 'registry_unavailable':
        case 'pending':
          return 'checking';
      }
      return null;
    }
    case 'resolve_attention':
      return from === 'needs_attention' ? 'checking' : null;
    case 'update':
      return from === 'verified' || from === 'expired' || from === 'unverifiable' || from === 'needs_attention' || from === 'submitted' ? 'checking' : null;
    case 'scheduled_recheck':
      // A scheduled re-check never downgrades: the credential stays verified until a new result (11 §4.7 item 1).
      return from === 'verified' ? 'verified' : null;
    case 'expire':
      return from === 'verified' ? 'expired' : null;
    case 'withdraw':
      return from === 'withdrawn' ? null : 'withdrawn';
  }
}

export interface VerificationDraft {
  readonly method: VerificationMethod | null;
  readonly result: VerificationResult;
  readonly evidenceGrade: EvidenceGrade | null;
  readonly registryId: string | null;
  readonly evidenceFileId: string | null;
  readonly decidedByKind: 'system' | 'staff';
  readonly exactRegistryMatch: boolean;
  readonly attentionCode: AttentionCode | null;
}

export type VerificationRuleFailure = 'method_required' | 'evidence_required' | 'human_actor_required' | 'grade_invalid' | 'attention_code_required';

/**
 * PRF-1 / C16 and PRF-2 / C4, checked before any write (the DB checks enforce the same rules):
 * - a `verified*` result has a method, an evidence file (snapshot with SHA-256) and an evidence grade;
 * - `registry_*` methods name the registry; `document_review` is never primary (D-42);
 * - `unverifiable` and `forgery_referred` are recorded by a person, with evidence of what was tried;
 * - a system actor may only record `verified` from an exact `registry_api` match, `needs_attention`, `expired` and
 *   `registry_unavailable`.
 */
export function checkVerificationRules(d: VerificationDraft): VerificationRuleFailure | null {
  if (d.method === null) return 'method_required';
  const verifiedLike = d.result === 'verified' || d.result === 'verified_with_note';
  if ((d.method === 'registry_api' || d.method === 'registry_manual') && d.registryId === null && d.result !== 'registry_unavailable') return 'method_required';
  if (verifiedLike && (d.evidenceFileId === null || d.evidenceGrade === null)) return 'evidence_required';
  if (verifiedLike && d.method === 'document_review' && d.evidenceGrade === 'primary') return 'grade_invalid';
  if ((d.result === 'unverifiable' || d.result === 'forgery_referred') && d.decidedByKind !== 'staff') return 'human_actor_required';
  if ((d.result === 'unverifiable' || d.result === 'forgery_referred') && d.evidenceFileId === null) return 'evidence_required';
  if (d.decidedByKind === 'system') {
    const allowed =
      d.result === 'needs_attention' ||
      d.result === 'expired' ||
      d.result === 'registry_unavailable' ||
      d.result === 'pending' ||
      (d.result === 'verified' && d.method === 'registry_api' && d.exactRegistryMatch);
    if (!allowed) return 'human_actor_required';
  }
  if (d.result === 'needs_attention' && d.attentionCode === null) return 'attention_code_required';
  return null;
}

/** Decision action per result (11 §5.1 RecordCredentialVerification, reason family CRED, 35 R-112). */
export function decisionActionFor(result: VerificationResult): `CRED/${string}` | null {
  switch (result) {
    case 'verified':
    case 'verified_with_note':
      return 'CRED/verify';
    case 'needs_attention':
      return 'CRED/request_info';
    case 'unverifiable':
      return 'CRED/unverifiable';
    case 'expired':
      return 'CRED/expire';
    case 'forgery_referred':
      return 'CRED/refer_forgery';
    default:
      return null;
  }
}

/**
 * Reason codes the profile commands cite (family CRED / IDV / BGC). [decided in build: no document names the sub-codes;
 * 18 must seed them in a published reason-code version before go-live (11 open question 2). Reported.]
 */
export const PROFILE_REASON_CODES = {
  credVerified: 'CRED/verified_primary_record',
  credVerifiedWithNote: 'CRED/verified_with_note',
  credRequestInfo: 'CRED/information_needed',
  credUnverifiable: 'CRED/not_verifiable',
  credExpired: 'CRED/expiry_date_passed',
  credLapsed: 'CRED/lapsed_at_registry',
  credForgery: 'CRED/suspected_forgery',
  idvPassed: 'IDV/vendor_checks_passed',
  idvManualPassed: 'IDV/manual_review_passed',
  idvRequestCheck: 'IDV/further_check_requested',
  idvReferred: 'IDV/suspected_impersonation',
  idvNameChange: 'IDV/legal_name_change_verified',
  bgcClear: 'BGC/report_reviewed_clear',
} as const;

/** Per-field match outcome from a registry (zod `CredentialMatchV1`, 11 §2.2). No free text. */
const matchLevel = z.enum(['exact', 'partial', 'none']);
export const credentialMatchV1Schema = z.object({
  name: matchLevel,
  number: matchLevel,
  dates: matchLevel,
  status: z.enum(['active', 'lapsed', 'suspended', 'unknown']),
  disciplineFlag: z.boolean(),
});
export type CredentialMatchV1 = z.infer<typeof credentialMatchV1Schema>;

export type RegistryOutcome =
  | { kind: 'verified' }
  | { kind: 'needs_attention'; attentionCode: AttentionCode }
  | { kind: 'expired' }
  | { kind: 'to_person'; disciplineFlag: boolean };

/**
 * 11 §4.3 item 3: automatic `verified` needs an exact name and number match, status `active` and no discipline flag.
 * Anything else goes to a person; a partial name or number becomes `needs_attention` the practitioner can fix; a
 * lapsed status is an expiry fact; a discipline flag goes to A-04 and to T&S, never an automatic decline.
 */
export function classifyRegistryMatch(m: CredentialMatchV1): RegistryOutcome {
  if (m.disciplineFlag) return { kind: 'to_person', disciplineFlag: true };
  if (m.status === 'lapsed') return { kind: 'expired' };
  if (m.number === 'none') return { kind: 'needs_attention', attentionCode: 'number_not_found' };
  if (m.status === 'suspended') return { kind: 'needs_attention', attentionCode: 'status_not_active' };
  if (m.name === 'partial' || m.name === 'none') return { kind: 'needs_attention', attentionCode: 'name_mismatch' };
  if (m.name === 'exact' && m.number === 'exact' && m.status === 'active') return { kind: 'verified' };
  return { kind: 'to_person', disciplineFlag: false };
}

/** Normalised (type, jurisdiction, number) for the duplicate-detection HMAC (11 §2.2 `number_hmac`). */
export function normaliseCredentialNumber(typeCode: string, jurisdiction: string | null, number: string): string {
  return `${typeCode}|${(jurisdiction ?? '').toUpperCase()}|${number.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
}

export function last4(number: string): string {
  const cleaned = number.normalize('NFKC').replace(/[^A-Za-z0-9]/g, '');
  return cleaned.slice(-4);
}

/** `next_recheck_on` = verified date + `profile.credential_recheck_days` (D-42). */
export function nextRecheckOn(verifiedOn: string, recheckDays: number): string {
  const d = new Date(`${verifiedOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + recheckDays);
  return d.toISOString().slice(0, 10);
}

/** A verified credential expires when `expires_on` is before today (issuer's date, UTC job, 11 §2.2). */
export function isPastExpiry(expiresOn: string | null, today: string): boolean {
  return expiresOn !== null && expiresOn < today;
}

/** Retry delay for the n-th registry_unavailable (1-based); the last delay repeats daily (11 §4.3 item 4). */
export function registryRetryDelaySeconds(schedule: readonly number[], failures: number): number {
  if (schedule.length === 0) return 86_400;
  return schedule[Math.min(Math.max(failures, 1), schedule.length) - 1] as number;
}

/** E-07 status chip and summary grouping. */
export function practitionerStatusLabel(s: CredentialStatus): 'not_yet_checked' | 'checking' | 'verified' | 'needs_attention' | 'could_not_verify' | 'expired' | 'withdrawn' {
  switch (s) {
    case 'submitted':
      return 'not_yet_checked';
    case 'checking':
      return 'checking';
    case 'verified':
      return 'verified';
    case 'needs_attention':
      return 'needs_attention';
    case 'unverifiable':
      return 'could_not_verify';
    case 'expired':
      return 'expired';
    case 'withdrawn':
      return 'withdrawn';
  }
}
