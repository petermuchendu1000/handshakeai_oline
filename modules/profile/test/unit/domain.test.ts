/** Pure domain rules of module 11 with literals (L1). Test IDs are the document's (ADR-0027). */
import { describe, expect, test } from 'vitest';
import { checkPause, maskFromWindows, windowsFromMask } from '../../src/domain/availability';
import { nextBgcStatus, reusableClear } from '../../src/domain/background-check';
import { checkVerificationRules, classifyRegistryMatch, decisionActionFor, isPastExpiry, last4, nextCredentialStatus, nextRecheckOn, normaliseCredentialNumber, registryRetryDelaySeconds } from '../../src/domain/credentials';
import { computeYearsInPractice, cvParseV1Schema, matchFields, nextCvStatus, normaliseParse } from '../../src/domain/cv';
import { checkHandle } from '../../src/domain/handle';
import { decideAttempt, failureOpensReview, nameMatch, nextIdvStatus, vendorDeleteOn } from '../../src/domain/identity';
import { fieldsWithAncestors, suppressSmallN, verifiedPrimaryTypeIds } from '../../src/domain/pool';
import { isPseudonymCode, pseudonymCode } from '../../src/domain/pseudonym';
import { checkPublish } from '../../src/domain/taxonomy';
import { allDeclarationsAccepted, canonicalDetails, jurisdictionAnswersValid } from '../../src/domain/work-authorisation';

const base = { method: 'registry_manual' as const, result: 'verified' as const, evidenceGrade: 'primary' as const, registryId: 'r', evidenceFileId: 'f', decidedByKind: 'staff' as const, exactRegistryMatch: false, attentionCode: null };

describe('C16 and C4 verification rules', () => {
  test('profile.c16_verification_requires_method_and_evidence: verified needs method, evidence and grade', () => {
    expect(checkVerificationRules(base)).toBeNull();
    expect(checkVerificationRules({ ...base, method: null })).toBe('method_required');
    expect(checkVerificationRules({ ...base, evidenceFileId: null })).toBe('evidence_required');
    expect(checkVerificationRules({ ...base, evidenceGrade: null })).toBe('evidence_required');
    expect(checkVerificationRules({ ...base, registryId: null })).toBe('method_required');
  });

  test('profile.c16_secondary_evidence_excluded_from_cred_ver: document review is never primary (D-42)', () => {
    expect(checkVerificationRules({ ...base, method: 'document_review', registryId: null })).toBe('grade_invalid');
    expect(checkVerificationRules({ ...base, method: 'document_review', registryId: null, evidenceGrade: 'secondary' })).toBeNull();
    expect(verifiedPrimaryTypeIds([
      { credentialTypeId: 'a', status: 'verified', evidenceGrade: 'primary', countsForCredVer: true },
      { credentialTypeId: 'b', status: 'verified', evidenceGrade: 'secondary', countsForCredVer: true },
      { credentialTypeId: 'c', status: 'verified', evidenceGrade: 'primary', countsForCredVer: false },
      { credentialTypeId: 'd', status: 'checking', evidenceGrade: null, countsForCredVer: true },
    ])).toEqual(['a']);
  });

  test('profile.c4_unverifiable_requires_human: the system never records unverifiable or forgery', () => {
    expect(checkVerificationRules({ ...base, result: 'unverifiable', decidedByKind: 'system' })).toBe('human_actor_required');
    expect(checkVerificationRules({ ...base, result: 'forgery_referred', decidedByKind: 'system' })).toBe('human_actor_required');
    expect(checkVerificationRules({ ...base, result: 'unverifiable', evidenceGrade: null })).toBeNull();
    expect(checkVerificationRules({ ...base, result: 'unverifiable', evidenceFileId: null })).toBe('evidence_required');
  });

  test('a system actor verifies only an exact registry_api match', () => {
    const sys = { ...base, decidedByKind: 'system' as const, method: 'registry_api' as const };
    expect(checkVerificationRules(sys)).toBe('human_actor_required');
    expect(checkVerificationRules({ ...sys, exactRegistryMatch: true })).toBeNull();
    expect(checkVerificationRules({ ...sys, method: 'registry_manual' as const, exactRegistryMatch: true })).toBe('human_actor_required');
    expect(checkVerificationRules({ ...sys, result: 'expired', evidenceFileId: null, evidenceGrade: null })).toBeNull();
  });

  test('registry matches: anything short of exact goes to a person; a discipline flag never declines', () => {
    const exact = { name: 'exact', number: 'exact', dates: 'exact', status: 'active', disciplineFlag: false } as const;
    expect(classifyRegistryMatch(exact)).toEqual({ kind: 'verified' });
    expect(classifyRegistryMatch({ ...exact, name: 'partial' })).toEqual({ kind: 'needs_attention', attentionCode: 'name_mismatch' });
    expect(classifyRegistryMatch({ ...exact, number: 'none' })).toEqual({ kind: 'needs_attention', attentionCode: 'number_not_found' });
    expect(classifyRegistryMatch({ ...exact, status: 'lapsed' })).toEqual({ kind: 'expired' });
    expect(classifyRegistryMatch({ ...exact, disciplineFlag: true })).toEqual({ kind: 'to_person', disciplineFlag: true });
  });

  test('decision actions follow the CRED family (R-112)', () => {
    expect(decisionActionFor('verified')).toBe('CRED/verify');
    expect(decisionActionFor('needs_attention')).toBe('CRED/request_info');
    expect(decisionActionFor('registry_unavailable')).toBeNull();
    expect(decisionActionFor('pending')).toBeNull();
  });
});

describe('credential state machine (11 §3.3)', () => {
  test('transitions', () => {
    expect(nextCredentialStatus('submitted', { kind: 'start_check' })).toBe('checking');
    expect(nextCredentialStatus('checking', { kind: 'result', result: 'verified_with_note' })).toBe('verified');
    expect(nextCredentialStatus('checking', { kind: 'result', result: 'forgery_referred' })).toBe('checking');
    expect(nextCredentialStatus('checking', { kind: 'result', result: 'registry_unavailable' })).toBe('checking');
    expect(nextCredentialStatus('verified', { kind: 'scheduled_recheck' })).toBe('verified');
    expect(nextCredentialStatus('verified', { kind: 'expire' })).toBe('expired');
    expect(nextCredentialStatus('needs_attention', { kind: 'resolve_attention' })).toBe('checking');
    expect(nextCredentialStatus('withdrawn', { kind: 'withdraw' })).toBeNull();
    expect(nextCredentialStatus('submitted', { kind: 'result', result: 'verified' })).toBeNull();
  });

  test('numbers, dates and retries', () => {
    expect(normaliseCredentialNumber('medical_licence', 'us-ca', ' a-12 34 ')).toBe('medical_licence|US-CA|A1234');
    expect(last4('A-123456')).toBe('3456');
    expect(nextRecheckOn('2026-10-09', 90)).toBe('2027-01-07');
    expect(isPastExpiry('2026-10-08', '2026-10-09')).toBe(true);
    expect(isPastExpiry('2026-10-09', '2026-10-09')).toBe(false);
    expect(isPastExpiry(null, '2026-10-09')).toBe(false);
    expect(registryRetryDelaySeconds([900, 3600, 14400, 86400], 1)).toBe(900);
    expect(registryRetryDelaySeconds([900, 3600, 14400, 86400], 9)).toBe(86400);
  });
});

describe('CV (11 §3.2, §4.2)', () => {
  test('state machine', () => {
    expect(nextCvStatus('uploaded', 'scan_started')).toBe('scanning');
    expect(nextCvStatus('scanning', 'scan_blocked')).toBe('rejected');
    expect(nextCvStatus('scanning', 'scan_clean')).toBe('parsing');
    expect(nextCvStatus('parsing', 'parse_ok')).toBe('parsed');
    expect(nextCvStatus('parse_failed', 'retry')).toBe('parsing');
    expect(nextCvStatus('parsed', 'confirm')).toBe('confirmed');
    expect(nextCvStatus('confirmed', 'delete')).toBe('deleted');
    expect(nextCvStatus('parsing', 'delete')).toBeNull();
  });

  test('CvParseV1 refuses invented shapes and keeps partial parses', () => {
    expect(cvParseV1Schema.safeParse({ schemaVersion: 1, headline: null, experience: [], education: [], fields: [], languages: [] }).success).toBe(true);
    expect(cvParseV1Schema.safeParse({ schemaVersion: 2, headline: null, experience: [], education: [], fields: [], languages: [] }).success).toBe(false);
    const p = cvParseV1Schema.parse({
      schemaVersion: 1,
      headline: { role: 'Sample Consultant', organisation: 'Sample Hospital', confidenceBps: 9000 },
      experience: [
        { role: 'Sample', organisation: 'Org', startOn: '2020-01', endOn: '2019-01', isCurrent: false, description: null, confidenceBps: 5000 },
        { role: 'Sample', organisation: 'Org', startOn: '2020-01', endOn: null, isCurrent: true, description: null, confidenceBps: 5000 },
      ],
      education: [],
      fields: [{ label: 'Cardiology', confidenceBps: 9000 }],
      languages: [{ code: 'en', level: 'native', confidenceBps: 9000 }, { code: 'en', level: 'fluent', confidenceBps: 1 }],
    });
    const n = normaliseParse(p);
    expect(n.experience).toHaveLength(1);
    expect(n.languages).toHaveLength(1);
  });

  test('fields match the taxonomy by slug, label or synonym; the rest become suggestions', () => {
    const tax = [
      { id: 'f1', slug: 'cardiology', label: 'Cardiology', synonyms: ['heart'], status: 'active' as const },
      { id: 'f2', slug: 'oncology', label: 'Oncology', synonyms: [], status: 'retired' as const },
    ];
    expect(matchFields(['cardiology ', 'Heart', 'Oncology', 'Marine biology'], tax)).toEqual({ matched: ['f1'], unmatched: ['Oncology', 'Marine biology'] });
  });

  test('years in practice are the union of role intervals (D-69)', () => {
    expect(computeYearsInPractice([{ startOn: '2010-01', endOn: '2014-12', isCurrent: false }, { startOn: '2012-01', endOn: null, isCurrent: true }], '2026-01')).toBe(16);
    expect(computeYearsInPractice([{ startOn: '2020-01', endOn: '2020-12', isCurrent: false }, { startOn: '2023-01', endOn: '2023-12', isCurrent: false }], '2026-10')).toBe(2);
    expect(computeYearsInPractice([], '2026-10')).toBe(0);
  });
});

describe('identity (11 §3.4; C4, C15)', () => {
  test('profile.c4_idv_failure_routes_to_person: attempts never lock; at the limit a person reviews', () => {
    const failed = (n: number) => Array.from({ length: n }, (_, i) => ({ status: 'failed' as const, method: 'provider' as const, createdAt: `2026-10-0${i + 1}T00:00:00.000Z` }));
    expect(decideAttempt(failed(2), 3, false)).toEqual({ kind: 'allowed', attemptNo: 3 });
    expect(decideAttempt(failed(3), 3, false)).toEqual({ kind: 'exhausted' });
    expect(failureOpensReview(3, 3)).toBe(true);
    expect(failureOpensReview(2, 3)).toBe(false);
    expect(decideAttempt([{ status: 'started', method: 'provider', createdAt: '2026-10-01T00:00:00.000Z' }], 3, false)).toEqual({ kind: 'session_open' });
    expect(decideAttempt([{ status: 'passed', method: 'provider', createdAt: '2026-10-01T00:00:00.000Z' }], 3, false)).toEqual({ kind: 'already_verified' });
    expect(decideAttempt([{ status: 'passed', method: 'provider', createdAt: '2026-10-01T00:00:00.000Z' }], 3, true)).toEqual({ kind: 'allowed', attemptNo: 1 });
    expect(decideAttempt([{ status: 'abandoned', method: 'provider', createdAt: '2026-10-01T00:00:00.000Z' }], 3, false)).toEqual({ kind: 'allowed', attemptNo: 1 });
  });

  test('name matching and transitions', () => {
    expect(nameMatch('María García López', ['Maria Garcia Lopez'])).toBe('exact');
    expect(nameMatch('J. A. Smith', ['Jane Anne Smith'])).toBe('partial');
    expect(nameMatch('John Brown', ['Jane Smith'])).toBe('none');
    expect(nameMatch(null, ['Jane Smith'])).toBe('none');
    expect(nextIdvStatus('started', 'processing')).toBe('processing');
    expect(nextIdvStatus('processing', 'in_review')).toBe('processing');
    expect(nextIdvStatus('passed', 'failed')).toBeNull();
    expect(nextIdvStatus('processing', 'processing')).toBeNull();
    expect(vendorDeleteOn('2026-10-09', 30)).toBe('2026-11-08');
    expect(vendorDeleteOn('2026-10-09', 0)).toBe('2026-10-09');
  });
});

describe('pseudonyms, handles, availability, declarations, taxonomy, background checks, pool', () => {
  test('profile.pseudonym_unique_never_reused (domain): codes use the Crockford alphabet', () => {
    expect(pseudonymCode('lab_org', new Uint8Array([0, 1, 31, 30]), 4)).toBe('P-01ZY');
    expect(isPseudonymCode('referee_network', pseudonymCode('referee_network', new Uint8Array([5, 6, 7, 8]), 4))).toBe(true);
  });

  test('handles (R-014) and reserved words', () => {
    expect(checkHandle('Dr-Sample', ['admin']).result).toBe('ok');
    expect(checkHandle('ab', []).result).toBe('invalid');
    expect(checkHandle('-abc', []).result).toBe('invalid');
    expect(checkHandle('admin', ['admin']).result).toBe('reserved');
  });

  test('profile.c20_availability_not_lab_visible (domain): windows are a forecast mask', () => {
    const w = [{ day: 0, part: 0 }, { day: 6, part: 2 }];
    expect(windowsFromMask(maskFromWindows(w))).toEqual(w);
    expect(checkPause('2026-10-10T00:00:00.000Z', '2026-10-09T00:00:00.000Z', 90)).toBe('ok');
    expect(checkPause('2026-10-08T00:00:00.000Z', '2026-10-09T00:00:00.000Z', 90)).toBe('past');
    expect(checkPause('2027-10-08T00:00:00.000Z', '2026-10-09T00:00:00.000Z', 90)).toBe('too_long');
  });

  test('declarations: all three required; no unpublished jurisdiction questions; salted canonical details', () => {
    const sha = 'a'.repeat(64);
    expect(allDeclarationsAccepted([{ key: 'legal_to_contract', accepted: true, copy_version_sha256: sha }])).toBe(false);
    expect(allDeclarationsAccepted(['legal_to_contract', 'work_from_country', 'tell_us_of_changes'].map((key) => ({ key: key as 'legal_to_contract', accepted: true, copy_version_sha256: sha })))).toBe(true);
    expect(jurisdictionAnswersValid('GB', { ir35: 'yes' })).toBe(false);
    expect(jurisdictionAnswersValid('GB', null)).toBe(true);
    const d = { residenceRegion: null, residenceCity: 'Sample City', postalCode: null, jurisdictionAnswers: null };
    expect(canonicalDetails('p1', 1, d)).not.toBe(canonicalDetails('p1', 2, d));
  });

  test('taxonomy publication guards', () => {
    expect(checkPublish([{ kind: 'add_field', slug: 'a' }, { kind: 'add_field', slug: 'a' }], new Set(), 'u1', null)).toBe('slug_conflict');
    expect(checkPublish([{ kind: 'retire_field', slug: 'a' }], new Set(['a']), 'u1', null)).toBe('approver_required');
    expect(checkPublish([{ kind: 'retire_field', slug: 'a' }], new Set(['a']), 'u1', 'u1')).toBe('same_approver');
    expect(checkPublish([{ kind: 'retire_field', slug: 'a' }], new Set(['a']), 'u1', 'u2')).toBe('ok');
  });

  test('background checks: never a failed state; D-20 reuse', () => {
    expect(nextBgcStatus('in_progress', 'result_review')).toBe('needs_review');
    expect(nextBgcStatus('needs_review', 'review_clear')).toBe('clear');
    expect(nextBgcStatus('required', 'result_clear')).toBeNull();
    const rows = [{ status: 'clear' as const, reuseScope: 'practitioner' as const, validUntil: '2027-01-01', engagementId: 'e1' }];
    expect(reusableClear(rows, 'e2', '2026-10-09')).toBe(true);
    expect(reusableClear([{ ...rows[0]!, reuseScope: 'engagement' }], 'e2', '2026-10-09')).toBe(false);
  });

  test('profile.small_n_suppression (domain) and field ancestors', () => {
    expect(suppressSmallN(4)).toBeNull();
    expect(suppressSmallN(5)).toBe(5);
    expect(fieldsWithAncestors(['c'], new Map([['c', 'b'], ['b', 'a'], ['a', null]]))).toEqual(['a', 'b', 'c']);
  });
});
