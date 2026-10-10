/**
 * 23's pure rules (23 §10.1). Test ids are the document's invariant test names where it names one.
 */
import { describe, expect, test } from 'vitest';
import { checkPublish, checkResult, overlaps, parseScoringSpec, rankBands, suppressRaters } from '../../src/domain/benchmarks';
import { canRevoke, checkGrant, expiryWarningOn, isActiveAt, subjectKindsFor, withdrawalDueAt } from '../../src/domain/consents';
import { gateCacheTag, isCommitmentId, resolveVariant, unknownGate } from '../../src/domain/gates';
import { checkNoticeAndStatus, checkPlainSummary, daysBetween, isPractitionerFacing, nextVersionLabel, parseVersionRef, requiresAcknowledgement } from '../../src/domain/legal';
import { resolveTarget } from '../../src/domain/redirects';
import { commitmentParam } from '../../src/commands/_support';

describe('content.gate_fails_closed_to_prelive (CNT-2)', () => {
  test('only a claimed commitment renders the live variant', () => {
    expect(resolveVariant({ claimability: 'claimed', status: 'active' })).toBe('live');
    for (const claimability of ['claimable', 'not_claimable', 'revoked', 'unknown'] as const) {
      expect(resolveVariant({ claimability, status: 'active' })).toBe('prelive');
    }
  });

  test('a retired gate renders pre-live even when the commitment is claimed', () => {
    expect(resolveVariant({ claimability: 'claimed', status: 'retired' })).toBe('prelive');
  });

  test('an unknown key answers pre-live, exists false, with its cache tag', () => {
    const answer = unknownGate('M-07.hero.promise');
    expect(answer).toMatchObject({ exists: false, variant: 'prelive', claimability: 'unknown', cacheTag: 'gate:M-07.hero.promise' });
    expect(gateCacheTag('x')).toBe('gate:x');
  });

  test('commitment ids are C1 to C22', () => {
    expect(isCommitmentId('C1')).toBe(true);
    expect(isCommitmentId('C22')).toBe(true);
    expect(isCommitmentId('C23')).toBe(false);
    expect(isCommitmentId('C0')).toBe(false);
  });
});

describe('content.material_change_needs_notice (CNT-4)', () => {
  const base = { today: '2026-10-10', isMaterial: true, isFirstVersion: false, nonMaterialReason: null, noticeDays: 30 };

  test('a material change with less than the notice period is refused', () => {
    expect(checkNoticeAndStatus({ ...base, effectiveOn: '2026-10-20' })).toEqual({ ok: false, reason: 'notice_too_short', noticeDays: 10, requiredDays: 30 });
  });

  test('exactly the notice period is accepted and scheduled', () => {
    expect(checkNoticeAndStatus({ ...base, effectiveOn: '2026-11-09' })).toEqual({ ok: true, status: 'scheduled' });
  });

  test('a first version takes effect at once', () => {
    expect(checkNoticeAndStatus({ ...base, isFirstVersion: true, effectiveOn: '2026-10-10' })).toEqual({ ok: true, status: 'in_force' });
  });

  test('a non-material change needs a reason once a version exists', () => {
    expect(checkNoticeAndStatus({ ...base, isMaterial: false, effectiveOn: '2026-10-10' })).toEqual({ ok: false, reason: 'non_material_reason_required' });
    expect(checkNoticeAndStatus({ ...base, isMaterial: false, nonMaterialReason: 'Typo in §4.2; no change in meaning', effectiveOn: '2026-10-10' })).toEqual({ ok: true, status: 'in_force' });
  });

  test('daysBetween counts civil days, not instants', () => {
    expect(daysBetween('2026-10-10', '2026-11-09')).toBe(30);
    expect(daysBetween('2026-10-10', '2026-10-10')).toBe(0);
  });
});

describe('legal hub rules (C19, C3)', () => {
  test('practitioner-facing documents are the five 00 §12.1 names', () => {
    for (const key of ['practitioner_agreement', 'terms', 'privacy_practitioners', 'referral_terms', 'work_log_policy']) {
      expect(isPractitionerFacing(key)).toBe(true);
    }
    expect(isPractitionerFacing('cookies')).toBe(false);
  });

  test('acknowledgement is asked only for the documents that require it', () => {
    expect(requiresAcknowledgement('terms')).toBe(true);
    expect(requiresAcknowledgement('subprocessors')).toBe(false);
  });

  test('a material change bumps the major, a clarification the minor', () => {
    expect(nextVersionLabel(null, true)).toBe('v1.0');
    expect(nextVersionLabel('v3.2', true)).toBe('v4.0');
    expect(nextVersionLabel('v3.2', false)).toBe('v3.3');
  });

  test('the plain summary is 1 to 8 bullets (CNT-LEGAL)', () => {
    expect(checkPlainSummary(['one']).ok).toBe(true);
    expect(checkPlainSummary([]).ok).toBe(false);
    expect(checkPlainSummary(Array.from({ length: 9 }, () => 'x')).ok).toBe(false);
    expect(checkPlainSummary(['  ']).ok).toBe(false);
  });

  test('a version ref is a uuid, a typed id or key@label', () => {
    expect(parseVersionRef('0192f2b0-0000-7000-8000-000000000001')).toEqual({ kind: 'id', id: '0192f2b0-0000-7000-8000-000000000001' });
    expect(parseVersionRef('practitioner_agreement@v3.2')).toEqual({ kind: 'key', documentKey: 'practitioner_agreement', versionLabel: 'v3.2' });
    expect(parseVersionRef('lgv_01H8XGJWBWBAQ5F3YTWMZ9K3QT')).toMatchObject({ kind: 'typed' });
    expect(parseVersionRef('nonsense')).toBeNull();
  });
});

describe('content.named_person_requires_consent (CNT-6)', () => {
  const grant = {
    consentType: 'story_portrait' as const, subjectKind: 'practitioner' as const, practitionerId: 'p1',
    labOrgId: null, scope: {}, evidenceFileId: null, grantedVia: 'in_app' as const,
  };

  test('a practitioner consent names a practitioner and no lab', () => {
    expect(checkGrant(grant)).toEqual({ ok: true });
    expect(checkGrant({ ...grant, practitionerId: null })).toEqual({ ok: false, reason: 'subject_id_missing' });
    expect(checkGrant({ ...grant, labOrgId: 'l1' })).toEqual({ ok: false, reason: 'subject_id_unexpected' });
  });

  test('an external person needs signed evidence', () => {
    expect(checkGrant({ ...grant, subjectKind: 'external_person', practitionerId: null })).toEqual({ ok: false, reason: 'evidence_required' });
    expect(checkGrant({ ...grant, subjectKind: 'external_person', practitionerId: null, evidenceFileId: 'f1' })).toEqual({ ok: true });
  });

  test('a client naming consent belongs to the lab org, never a practitioner', () => {
    expect(subjectKindsFor('case_study_naming')).toEqual(['lab_org']);
    expect(checkGrant({ ...grant, consentType: 'case_study_naming' })).toEqual({ ok: false, reason: 'subject_kind_not_allowed' });
    expect(checkGrant({ ...grant, consentType: 'case_study_naming', subjectKind: 'lab_org', practitionerId: null, labOrgId: 'l1' })).toEqual({ ok: true });
  });

  test('named_to_client carries the client in its scope (35 R-161)', () => {
    expect(checkGrant({ ...grant, consentType: 'named_to_client' })).toEqual({ ok: false, reason: 'named_to_client_scope_required' });
    expect(checkGrant({ ...grant, consentType: 'named_to_client', scope: { lab_org_id: 'l1' } })).toEqual({ ok: true });
  });

  test('revocation and expiry are read-time facts (Q-CNT-13)', () => {
    expect(isActiveAt({ status: 'active', expiresOn: null }, '2026-10-10')).toBe(true);
    expect(isActiveAt({ status: 'active', expiresOn: '2026-10-10' }, '2026-10-10')).toBe(true);
    expect(isActiveAt({ status: 'active', expiresOn: '2026-10-09' }, '2026-10-10')).toBe(false);
    expect(isActiveAt({ status: 'revoked', expiresOn: null }, '2026-10-10')).toBe(false);
  });

  test('the withdrawal window is the published parameter from the revocation instant', () => {
    expect(withdrawalDueAt('2026-10-10T12:00:00.000Z', 14)).toBe('2026-10-24T12:00:00.000Z');
    expect(expiryWarningOn('2026-11-01', 14)).toBe('2026-10-18');
  });

  test('only the subject revokes without a reason; comms_editor acts on a written request', () => {
    const consent = { practitionerId: 'p1', labOrgId: null };
    expect(canRevoke({ kind: 'practitioner', practitionerId: 'p1' }, consent)).toBe(true);
    expect(canRevoke({ kind: 'practitioner', practitionerId: 'p2' }, consent)).toBe(false);
    expect(canRevoke({ kind: 'staff', staffRoles: ['comms_editor'] }, consent)).toBe(true);
    expect(canRevoke({ kind: 'staff', staffRoles: ['data_owner'] }, consent)).toBe(false);
    expect(canRevoke({ kind: 'lab_member', labOrgId: 'l1' }, { practitionerId: null, labOrgId: 'l1' })).toBe(true);
  });
});

describe('content.no_individual_human_rows and rank bands (CNT-7, P3)', () => {
  const spec = parseScoringSpec({ metrics: [{ key: 'agreement', label: 'Agreement', has_ci: true }] });

  test('the scoring spec parses both the array and the object shape', () => {
    expect(spec).toEqual([{ key: 'agreement', label: 'Agreement', higherIsBetter: true, hasCi: true }]);
    expect(parseScoringSpec({ metrics: { error_rate: { label: 'Errors', direction: 'lower_is_better' } } }))
      .toEqual([{ key: 'error_rate', label: 'Errors', higherIsBetter: false, hasCi: true }]);
  });

  test('an expert row needs at least five raters', () => {
    const row = { metricKey: 'agreement', value: '0.8', ciLow: '0.7', ciHigh: '0.9', nItems: 200, nRaters: 4, subjectKind: 'expert_panel' as const };
    expect(checkResult(row, spec, { minNItems: 100, minRaters: 5 })).toEqual({ ok: false, reason: 'raters_too_few' });
    expect(checkResult({ ...row, nRaters: 5 }, spec, { minNItems: 100, minRaters: 5 })).toEqual({ ok: true });
  });

  test('n below the version minimum, an unknown metric and an invalid interval are refused', () => {
    const row = { metricKey: 'agreement', value: '0.8', ciLow: '0.7', ciHigh: '0.9', nItems: 10, nRaters: null, subjectKind: 'model' as const };
    expect(checkResult(row, spec, { minNItems: 100, minRaters: 5 })).toEqual({ ok: false, reason: 'n_too_small' });
    expect(checkResult({ ...row, nItems: 200, metricKey: 'other' }, spec, { minNItems: 100, minRaters: 5 })).toEqual({ ok: false, reason: 'metric_unknown' });
    expect(checkResult({ ...row, nItems: 200, ciLow: '0.9', ciHigh: '0.95' }, spec, { minNItems: 100, minRaters: 5 })).toEqual({ ok: false, reason: 'ci_invalid' });
    expect(checkResult({ ...row, nItems: 200, ciLow: null, ciHigh: null }, spec, { minNItems: 100, minRaters: 5 })).toEqual({ ok: false, reason: 'ci_required' });
  });

  test('rows whose intervals overlap the band leader share its band', () => {
    const rows = [
      { value: '0.90', ciLow: '0.86', ciHigh: '0.94' },
      { value: '0.88', ciLow: '0.84', ciHigh: '0.92' },
      { value: '0.70', ciLow: '0.66', ciHigh: '0.74' },
      { value: '0.69', ciLow: '0.65', ciHigh: '0.73' },
    ];
    expect(rankBands(rows, true).map((r) => r.rankBand)).toEqual([1, 1, 2, 2]);
    expect(overlaps(rows[0] as never, rows[2] as never)).toBe(false);
  });

  test('lower-is-better metrics band from the smallest value', () => {
    const rows = [{ value: '0.10', ciLow: null, ciHigh: null }, { value: '0.50', ciLow: null, ciHigh: null }];
    expect(rankBands(rows, false).map((r) => r.value)).toEqual(['0.10', '0.50']);
  });

  test('a rater count below the floor is suppressed, never shown (00 §4)', () => {
    expect(suppressRaters(4, 5)).toBeNull();
    expect(suppressRaters(7, 5)).toBe(7);
    expect(suppressRaters(null, 5)).toBeNull();
  });
});

describe('content.client_data_dataset_requires_consent (CNT-8, D-80)', () => {
  const base = { methodDocumentPublished: true, usesClientData: false, isDatasetPublic: false, clientConsentCount: 0, authorUserId: 'a', approverUserId: 'b', resultCount: 3 };

  test('a public dataset built from client data without consent is blocked', () => {
    expect(checkPublish({ ...base, usesClientData: true, isDatasetPublic: true })).toEqual({ ok: false, reason: 'client_data_consent_required' });
    expect(checkPublish({ ...base, usesClientData: true, isDatasetPublic: true, clientConsentCount: 1 })).toEqual({ ok: true });
  });

  test('client data stays publishable while the dataset itself is not public', () => {
    expect(checkPublish({ ...base, usesClientData: true, isDatasetPublic: false })).toEqual({ ok: true });
  });

  test('the method article must be published first, and the approver differs from the author', () => {
    expect(checkPublish({ ...base, methodDocumentPublished: false })).toEqual({ ok: false, reason: 'method_unpublished' });
    expect(checkPublish({ ...base, approverUserId: 'a' })).toEqual({ ok: false, reason: 'same_approver' });
    expect(checkPublish({ ...base, resultCount: 0 })).toEqual({ ok: false, reason: 'no_results' });
  });
});

describe('content.slug_change_requires_redirect (CNT-5): no chains, no loops', () => {
  test('a target that is itself a redirect source is rewritten to the final target', () => {
    const existing = [{ fromPath: '/b', toPath: '/c', statusCode: 301 as const }];
    expect(resolveTarget(existing, '/a', '/b')).toEqual({ ok: true, toPath: '/c', rewritten: true });
  });

  test('a cycle is refused', () => {
    const existing = [{ fromPath: '/b', toPath: '/a', statusCode: 301 as const }];
    expect(resolveTarget(existing, '/a', '/b')).toEqual({ ok: false, reason: 'loop' });
    expect(resolveTarget([], '/a', '/a')).toEqual({ ok: false, reason: 'loop' });
  });

  test('a new source that is already another rule target would chain, so it is refused', () => {
    const existing = [{ fromPath: '/x', toPath: '/a', statusCode: 301 as const }];
    expect(resolveTarget(existing, '/a', '/c')).toEqual({ ok: false, reason: 'target_is_source' });
  });

  test('a 410 has no target and never chains', () => {
    expect(resolveTarget([{ fromPath: '/b', toPath: '/c', statusCode: 301 }], '/a', null)).toEqual({ ok: true, toPath: null, rewritten: false });
  });
});

describe('content.notice_days_prefers_the_commitment_parameter (C19, 00 §12.3)', () => {
  const ctx = (values: Record<string, number>) => ({
    now: '2026-10-10T00:00:00.000Z' as never,
    getParameter: async <T,>(key: string) =>
      key in values
        ? { ok: true as const, value: { key, value: values[key] as T, versionNo: 1, effectiveFrom: '2026-10-10T00:00:00.000Z' as never, source: 'config' as const } }
        : { ok: false as const, error: { code: 'PLATFORM.PARAMETER_MISSING' as const, category: 'precondition' as const, messageKey: '', refCode: 'ERR-000000' } },
  });

  test('the contracted C19 value wins as soon as 25 has it in force', async () => {
    const result = await commitmentParam(ctx({ 'C19.terms_change_notice_days': 45, 'content.terms_change_notice_days': 30 }), 'C19.terms_change_notice_days', 'content.terms_change_notice_days');
    expect(result.ok && result.value).toBe(45);
  });

  test('the stopgap is used while C19 is still proposed, so a version can be published at all', async () => {
    const result = await commitmentParam(ctx({ 'content.terms_change_notice_days': 30 }), 'C19.terms_change_notice_days', 'content.terms_change_notice_days');
    expect(result.ok && result.value).toBe(30);
  });

  test('with neither readable the command fails closed rather than guessing a notice period', async () => {
    const result = await commitmentParam(ctx({}), 'C19.terms_change_notice_days', 'content.terms_change_notice_days');
    expect(result.ok).toBe(false);
  });
});
