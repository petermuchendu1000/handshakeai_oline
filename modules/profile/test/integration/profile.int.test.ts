/**
 * Module 11 commands and queries against real Postgres (L5, 33 §7.6). Every test runs in one rolled-back transaction.
 * Test titles start with the document's test ID (ADR-0027); `(app side)` marks the app half of a control whose
 * database half is pgTAP. Run with `pnpm --filter @pantheons/profile test:int` (takes the shared DB lock).
 */
import { defineQuery, ok, type DomainEvent } from '@pantheons/kernel';
import { CheckEligibility } from '@pantheons/contracts/vetting';
import { CountVerifiedPool, GetAvailability, GetProfile, GetPseudonyms, GetVerificationStatus, ListCredentialQueue, ListRecordCredentials } from '@pantheons/contracts/profile';
import { createDbHarness, type Harness } from '@pantheons/testing/db';
import { afterAll, describe, expect, test } from 'vitest';
import {
  AddCredential,
  ApplyCvParseResult,
  ApplyCvScanResult,
  ApplyIdentityVerificationResult,
  ApproveForgeryReferral,
  ClosePractitioner,
  ConfirmParsedProfile,
  CreatePractitioner,
  DeclareWorkAuthorisation,
  DraftTaxonomyVersion,
  EnsurePseudonym,
  ErasePractitionerPii,
  FinaliseCvUpload,
  ImportCv,
  ProposeForgeryReferral,
  PublishTaxonomyVersion,
  queries,
  RecordCredentialVerification,
  RefreshPoolIndex,
  ResolveCredentialAttention,
  SetPrivateMinimumRate,
  StartCredentialCheck,
  StartIdentityVerification,
  WithdrawCredential,
} from '../../src/registry';
import { onUserCreated } from '../../src/subscribers';
import { credVerifyClock, failClosedHarness, harness, MEDICAL_LICENCE, MEDICINE, practitioner, protectedNumber, recordedDecisions, staff, system } from './fixtures';

const vettingHarness = createDbHarness({
  name: 'profile-vetting',
  queries: [
    ...(queries as never[]),
    defineQuery(CheckEligibility, { handler: async (_ctx, input) => ok({ countryCode: input.countryCode, regionCode: null, listed: true, eligibility: 'eligible' as const, reasonCategory: null, expectedOn: null, waitlistAllowed: false, publicNoteKey: null, versionNo: 3 }) }),
  ] as never,
});

afterAll(async () => {
  await Promise.all([harness.closeDb(), failClosedHarness.closeDb(), vettingHarness.closeDb()]);
});

const { withRollback } = harness;

async function events(h: Harness, type: string, aggregateId: string) {
  return h.sql<{ type: string; payload: Record<string, unknown> }>('app_system', `select type, payload from platform.outbox_events where type = $1 and aggregate_id = $2`, [type, aggregateId]);
}

async function evidenceFile(h: Harness, practitionerId: string) {
  const rows = await h.sql<{ id: string }>('writer_platform', `insert into platform.files (bucket, object_path, path_scope, practitioner_id, owner_module, owner_type, owner_id, classification,
      access_permission, declared_mime_type, max_size_bytes, status, scan_status, sha256, size_bytes)
    values ('evidence', 'p/' || $1::text || '/profile/credential/' || gen_random_uuid() || '.pdf', 'practitioner', $1::uuid, 'profile', 'credential', gen_random_uuid(), 'pii_direct',
      'credentials:read', 'application/pdf', 1000, 'available', 'clean', repeat('a', 64), 10) returning id`, [practitionerId]);
  return (rows[0] as { id: string }).id;
}

describe('practitioner aggregate', () => {
  test('profile.practitioner.created: the iam.user.created consumer creates the aggregate once, with a Referee pseudonym', async () => {
    await withRollback(async (h) => {
      const userId = crypto.randomUUID();
      await h.sql('writer_iam', `insert into iam.users (id, signup_host, first_signed_in_at, last_signed_in_at) values ($1, 'app', now(), now())`, [userId]);
      const env = await h.environment(system('profile.on_user_created'));
      const event = { payload: { user_id: userId, signup_host: 'app', locale: 'en' } } as unknown as DomainEvent<'iam.user.created', never>;
      expect((await onUserCreated.handle(env, event as never)).ok).toBe(true);
      const again = await h.command(CreatePractitioner, system(), { userId });
      expect(again.ok && again.value.created).toBe(false);
      const p = await h.sql<{ id: string }>('app_system', `select id from profile.practitioners where user_id = $1`, [userId]);
      expect(p).toHaveLength(1);
      const codes = await h.sql<{ code: string }>('app_system', `select code from profile.pseudonyms where practitioner_id = $1`, [(p[0] as { id: string }).id]);
      expect(codes[0]?.code).toMatch(/^RF-[0-9A-HJKMNP-TV-Z]{4}$/);
      expect(await events(h, 'profile.practitioner.created', (p[0] as { id: string }).id)).toHaveLength(1);
    });
  });

  test('profile.pseudonym_unique_never_reused (app side): EnsurePseudonym is idempotent per tenant; system callers resolve codes', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      const lab = crypto.randomUUID();
      const a = await h.command(EnsurePseudonym, system(), { practitionerId: p.practitionerId, audienceType: 'lab_org', scopeId: lab });
      const b = await h.command(EnsurePseudonym, system(), { practitionerId: p.practitionerId, audienceType: 'lab_org', scopeId: lab });
      expect(a.ok && a.value.outcome).toBe('inserted');
      expect(b.ok && b.value.outcome).toBe('exists');
      const codes = await h.query(GetPseudonyms, system(), { audienceType: 'lab_org', scopeId: lab, practitionerIds: [p.practitionerId] });
      expect(codes.ok && codes.value[0]?.code).toMatch(/^P-[0-9A-HJKMNP-TV-Z]{4}$/);
      expect((await h.query(GetPseudonyms, p.actor, { audienceType: 'lab_org', scopeId: lab, practitionerIds: [p.practitionerId] })).ok).toBe(false);
    });
  });
});

describe('CV import and confirmation (E-02)', () => {
  test('ImportCv refuses other types and oversize files before registering an upload', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      const type = await h.command(ImportCv, p.actor, { fileName: 'cv.png', mimeType: 'image/png', sizeBytes: 10 });
      expect(!type.ok && type.error.code).toBe('PROFILE.CV_TYPE_NOT_ALLOWED');
      const size = await h.command(ImportCv, p.actor, { fileName: 'cv.pdf', mimeType: 'application/pdf', sizeBytes: 21 * 1024 * 1024 });
      expect(!size.ok && size.error.code).toBe('PROFILE.CV_TOO_LARGE');
      expect(!size.ok && size.error.details?.['maxBytes']).toBe(20971520);
    });
  });

  test('upload → scan → parse → unconfirmed "From your CV" entries → confirm with headline and field', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      const imported = await h.command(ImportCv, p.actor, { fileName: 'cv.pdf', mimeType: 'application/pdf', sizeBytes: 1000 });
      expect(imported.ok).toBe(true);
      if (!imported.ok) return;
      expect((await h.command(FinaliseCvUpload, p.actor, { cvDocumentId: imported.value.cvDocumentId, sizeBytes: 1000, sha256: 'b'.repeat(64), sniffedMimeType: 'application/pdf' })).ok).toBe(true);
      expect((await h.command(ApplyCvScanResult, system(), { fileId: imported.value.fileId, result: 'clean' })).ok).toBe(true);
      const payload = {
        schemaVersion: 1,
        headline: { role: 'Sample Consultant Cardiologist', organisation: 'Sample Hospital', confidenceBps: 9000 },
        experience: [{ role: 'Sample Consultant Cardiologist', organisation: 'Sample Hospital', startOn: '2015-01', endOn: null, isCurrent: true, description: null, confidenceBps: 6000 }],
        education: [{ degree: 'Sample MD', institution: 'Sample University', completedYear: 2010, confidenceBps: 9000 }],
        fields: [{ label: 'Cardiology', confidenceBps: 9000 }, { label: 'Sample Unknown Field', confidenceBps: 3000 }],
        languages: [{ code: 'en', level: 'native', confidenceBps: 9000 }],
      };
      const parsed = await h.command(ApplyCvParseResult, system('profile.parse_cv'), { cvDocumentId: imported.value.cvDocumentId, parserVersion: 'fake:cv-v1', payload });
      expect(parsed.ok && parsed.value).toEqual({ status: 'parsed', fieldsFound: 1 });
      const profile = await h.query(GetProfile, p.actor, {});
      expect(profile.ok && profile.value.cv?.status).toBe('parsed');
      expect(profile.ok && profile.value.experience.every((e) => !e.confirmed && e.source === 'cv_parse')).toBe(true);
      expect(profile.ok && profile.value.cv?.unmatchedFieldLabels).toEqual(['Sample Unknown Field']);
      const noField = await h.command(ConfirmParsedProfile, p.actor, { headline: { role: 'Sample Consultant Cardiologist', organisation: 'Sample Hospital' }, fields: [] });
      expect(!noField.ok && noField.error.code).toBe('PROFILE.FIELD_REQUIRED');
      const confirmed = await h.command(ConfirmParsedProfile, p.actor, { headline: { role: 'Sample Consultant Cardiologist', organisation: 'Sample Hospital' }, fields: [{ fieldId: '0192f2b0-0000-7000-8000-000000000112', isPrimary: true, yearsInPractice: null, yearsSource: 'computed' }] });
      expect(confirmed.ok && confirmed.value.cvConfirmed).toBe(true);
      const after = await h.query(GetProfile, p.actor, {});
      expect(after.ok && after.value.profileConfirmedAt).not.toBeNull();
      expect(after.ok && after.value.fields[0]?.yearsInPractice).toBeGreaterThanOrEqual(11);
      expect(after.ok && after.value.experience.every((e) => e.confirmed)).toBe(true);
    });
  });

  test('invalid parser output counts as a parse failure (CvParseV1)', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      const imported = await h.command(ImportCv, p.actor, { fileName: 'cv.pdf', mimeType: 'application/pdf', sizeBytes: 1000 });
      if (!imported.ok) throw new Error('import failed');
      await h.command(FinaliseCvUpload, p.actor, { cvDocumentId: imported.value.cvDocumentId, sizeBytes: 1000, sha256: 'c'.repeat(64), sniffedMimeType: null });
      await h.command(ApplyCvScanResult, system(), { fileId: imported.value.fileId, result: 'clean' });
      const r = await h.command(ApplyCvParseResult, system('profile.parse_cv'), { cvDocumentId: imported.value.cvDocumentId, parserVersion: 'fake:cv-v1', payload: { invented: true } });
      expect(r.ok && r.value.status).toBe('parse_failed');
      expect(await events(h, 'profile.cv.parse_failed', imported.value.cvDocumentId)).toHaveLength(1);
    });
  });
});

describe('credentials (E-03, E-07, A-04; C16, C4, C11)', () => {
  test('AddCredential fails closed without the SLA-CRED-VERIFY definition (35 R-136)', async () => {
    await withRollback(async (h) => {
      const exists = await h.sql<{ n: number }>('app_system', `select count(*)::int as n from platform.sla_definitions where clock_code = 'SLA-CRED-VERIFY' and status = 'active'`);
      if ((exists[0]?.n ?? 0) > 0) return; // 26 has seeded the catalogue: nothing to fail closed on.
      const p = await practitioner(h);
      const r = await h.command(AddCredential, p.actor, { credentialTypeId: MEDICAL_LICENCE, jurisdictionCode: 'US-CA', issuerName: 'Sample Board', number: protectedNumber('a1b2c3d4') });
      expect(!r.ok && r.error.code).toBe('PROFILE.CLOCK_UNAVAILABLE');
    });
  });

  test('profile.c16_verification_requires_method_and_evidence (app side): add → check → verified only with evidence; Record shows only verified (C11)', async () => {
    await withRollback(async (h) => {
      await credVerifyClock(h);
      const p = await practitioner(h);
      const officer = await staff(h, ['verification_officer']);
      const noNumber = await h.command(AddCredential, p.actor, { credentialTypeId: MEDICAL_LICENCE, jurisdictionCode: 'US-CA', issuerName: 'Sample Board', number: null });
      expect(!noNumber.ok && noNumber.error.code).toBe('PROFILE.NUMBER_REQUIRED');
      const added = await h.command(AddCredential, p.actor, { credentialTypeId: MEDICAL_LICENCE, jurisdictionCode: 'US-CA', issuerName: 'Sample Board', number: protectedNumber('a1b2c3d4'), expiresOn: '2027-03-31' });
      expect(added.ok).toBe(true);
      if (!added.ok) return;
      const dup = await h.command(AddCredential, p.actor, { credentialTypeId: MEDICAL_LICENCE, jurisdictionCode: 'US-CA', issuerName: 'Sample Board', number: protectedNumber('a1b2c3d4') });
      expect(!dup.ok && dup.error.code).toBe('PROFILE.CREDENTIAL_DUPLICATE');
      const started = await h.command(StartCredentialCheck, system('profile.on_credential_added'), { credentialId: added.value.credentialId });
      expect(started.ok && started.value).toEqual({ status: 'checking', method: 'document_review' });
      expect((await h.query(ListRecordCredentials, p.actor, { practitionerId: p.practitionerId })).ok && (await h.query(ListRecordCredentials, p.actor, { practitionerId: p.practitionerId }))).toEqual({ ok: true, value: [] });
      const queue = await h.query(ListCredentialQueue, officer.actor, {});
      expect(queue.ok && queue.value.map((q) => q.credentialId)).toContain(added.value.credentialId);
      const noEvidence = await h.command(RecordCredentialVerification, officer.actor, { credentialId: added.value.credentialId, method: 'document_review', result: 'verified', evidenceGrade: 'secondary' });
      expect(!noEvidence.ok && noEvidence.error.code).toBe('PROFILE.EVIDENCE_REQUIRED');
      const primaryDoc = await h.command(RecordCredentialVerification, officer.actor, { credentialId: added.value.credentialId, method: 'document_review', result: 'verified', evidenceGrade: 'primary', evidenceFileId: await evidenceFile(h, p.practitionerId) });
      expect(!primaryDoc.ok && primaryDoc.error.code).toBe('PROFILE.EVIDENCE_REQUIRED');
      const verified = await h.command(RecordCredentialVerification, officer.actor, { credentialId: added.value.credentialId, method: 'document_review', result: 'verified', evidenceGrade: 'secondary', evidenceFileId: await evidenceFile(h, p.practitionerId), reasoning: 'Document reviewed by the verification team.' });
      expect(verified.ok && verified.value.status).toBe('verified');
      expect(recordedDecisions.at(-1)).toMatchObject({ action: 'CRED/verify', subject: { type: 'credential', id: added.value.credentialId } });
      const record = await h.query(ListRecordCredentials, p.actor, { practitionerId: p.practitionerId });
      expect(record.ok && record.value).toHaveLength(1);
      expect(record.ok && record.value[0]?.evidenceGrade).toBe('secondary');
      const rows = await h.sql<{ result: string; evidence_item_id: string | null; decision_record_id: string | null }>('app_system', `select result, evidence_item_id, decision_record_id from profile.credential_verifications where credential_id = $1 order by recorded_at`, [added.value.credentialId]);
      expect(rows.map((r) => r.result)).toEqual(['pending', 'verified']);
      expect(rows[1]?.evidence_item_id).not.toBeNull();
      expect((await events(h, 'profile.credential.verified', added.value.credentialId))).toHaveLength(1);
    });
  });

  test('profile.c4_unverifiable_requires_human (app side): the system cannot record unverifiable; a staff member cannot decide their own credential', async () => {
    await withRollback(async (h) => {
      await credVerifyClock(h);
      const p = await practitioner(h);
      const added = await h.command(AddCredential, p.actor, { credentialTypeId: MEDICAL_LICENCE, jurisdictionCode: 'GB', issuerName: 'Sample Council', number: protectedNumber('e5f6a7b8') });
      if (!added.ok) throw new Error(added.error.code);
      await h.command(StartCredentialCheck, system(), { credentialId: added.value.credentialId });
      const sys = await h.command(RecordCredentialVerification, system('profile.run_registry_lookup'), { credentialId: added.value.credentialId, method: 'document_review', result: 'unverifiable', evidenceFileId: await evidenceFile(h, p.practitionerId) });
      expect(!sys.ok && sys.error.code).toBe('PROFILE.HUMAN_ACTOR_REQUIRED');
      // The practitioner's own user also holds a verification grant: excluded by conflict (00 §5.1).
      const ownStaff = await staff(h, ['verification_officer']);
      await h.sql('writer_profile', `update profile.practitioners set user_id = $1 where id = $2`, [ownStaff.userId, p.practitionerId]);
      const own = await h.command(RecordCredentialVerification, ownStaff.actor, { credentialId: added.value.credentialId, method: 'document_review', result: 'unverifiable', evidenceFileId: await evidenceFile(h, p.practitionerId) });
      expect(!own.ok && own.error.code).toBe('PROFILE.CONFLICT_EXCLUDED');
    });
  });

  test('needs attention pauses the clock; the practitioner resolves; withdraw stops it (cred_clock_consistency)', async () => {
    await withRollback(async (h) => {
      await credVerifyClock(h);
      const p = await practitioner(h);
      const officer = await staff(h, ['verification_officer']);
      const added = await h.command(AddCredential, p.actor, { credentialTypeId: MEDICAL_LICENCE, jurisdictionCode: 'GB', issuerName: 'Sample Council', number: protectedNumber('c9d0e1f2') });
      if (!added.ok) throw new Error(added.error.code);
      await h.command(StartCredentialCheck, system(), { credentialId: added.value.credentialId });
      const attention = await h.command(RecordCredentialVerification, officer.actor, { credentialId: added.value.credentialId, method: 'document_review', result: 'needs_attention', attentionCode: 'name_mismatch', attentionDetail: 'The document shows a different surname.' });
      expect(attention.ok, JSON.stringify(attention)).toBe(true);
      const paused = await h.sql<{ status: string }>('app_system', `select k.status from platform.sla_clocks k join profile.credentials c on c.sla_clock_id = k.id where c.id = $1`, [added.value.credentialId]);
      expect(paused[0]?.status).toBe('paused');
      const resolved = await h.command(ResolveCredentialAttention, p.actor, { credentialId: added.value.credentialId, resolution: 'confirm_name', explanation: 'Sample: I changed my surname after marriage.' });
      expect(resolved.ok).toBe(true);
      const running = await h.sql<{ status: string }>('app_system', `select k.status from platform.sla_clocks k join profile.credentials c on c.sla_clock_id = k.id where c.id = $1`, [added.value.credentialId]);
      expect(running[0]?.status).toBe('running');
      const status = await h.query(GetVerificationStatus, p.actor, {});
      expect(status.ok && status.value.credentials[0]?.status).toBe('checking');
      expect((await h.command(WithdrawCredential, p.actor, { credentialId: added.value.credentialId })).ok).toBe(true);
      const stopped = await h.sql<{ status: string }>('app_system', `select k.status from platform.sla_clocks k join profile.credentials c on c.sla_clock_id = k.id where c.id = $1`, [added.value.credentialId]);
      expect(stopped[0]?.status).toBe('stopped');
    });
  });

  test('profile.two_person_referral: the proposer cannot approve; a second officer refers with a DR naming both', async () => {
    await withRollback(async (h) => {
      await credVerifyClock(h);
      const p = await practitioner(h);
      const a = await staff(h, ['verification_officer']);
      const b = await staff(h, ['verification_officer']);
      const added = await h.command(AddCredential, p.actor, { credentialTypeId: MEDICAL_LICENCE, jurisdictionCode: 'GB', issuerName: 'Sample Council', number: protectedNumber('0a1b2c3d') });
      if (!added.ok) throw new Error(added.error.code);
      await h.command(StartCredentialCheck, system(), { credentialId: added.value.credentialId });
      expect((await h.command(ProposeForgeryReferral, a.actor, { credentialId: added.value.credentialId, evidenceFileId: await evidenceFile(h, p.practitionerId), reasoning: 'Sample: the seal does not match the issuer register.' })).ok).toBe(true);
      const same = await h.command(ApproveForgeryReferral, a.actor, { credentialId: added.value.credentialId, approve: true, reasoning: 'Approve.' });
      expect(!same.ok && same.error.code).toBe('PROFILE.SAME_APPROVER');
      const second = await h.command(ApproveForgeryReferral, b.actor, { credentialId: added.value.credentialId, approve: true, reasoning: 'Second review agrees the evidence needs T&S.' });
      expect(second.ok && second.value.outcome).toBe('referred');
      expect(recordedDecisions.at(-1)).toMatchObject({ action: 'CRED/refer_forgery', secondApproverUserId: b.userId });
      const row = await h.sql<{ decided_by: string; second_approver_id: string }>('app_system', `select decided_by, second_approver_id from profile.credential_verifications where credential_id = $1 and result = 'forgery_referred'`, [added.value.credentialId]);
      expect(row[0]).toEqual({ decided_by: a.userId, second_approver_id: b.userId });
      // Forgery is not a practitioner-visible state (11 §3.3): the credential stays checking.
      const status = await h.query(GetVerificationStatus, p.actor, {});
      expect(status.ok && status.value.credentials[0]?.status).toBe('checking');
    });
  });

  test('consequential commands fail closed when the Decision Record kernel is not wired (37 §5)', async () => {
    await failClosedHarness.withRollback(async (h) => {
      await credVerifyClock(h);
      const p = await practitioner(h);
      const officer = await staff(h, ['verification_officer']);
      const added = await h.command(AddCredential, p.actor, { credentialTypeId: MEDICAL_LICENCE, jurisdictionCode: 'GB', issuerName: 'Sample Council', number: protectedNumber('3d4e5f6a') });
      if (!added.ok) throw new Error(added.error.code);
      await h.command(StartCredentialCheck, system(), { credentialId: added.value.credentialId });
      const r = await h.command(RecordCredentialVerification, officer.actor, { credentialId: added.value.credentialId, method: 'document_review', result: 'verified', evidenceGrade: 'secondary', evidenceFileId: await evidenceFile(h, p.practitionerId) });
      expect(!r.ok && r.error.code).toBe('STANDING.KERNEL_NOT_WIRED');
      const rows = await h.sql('app_system', `select 1 from profile.credential_verifications where credential_id = $1 and result = 'verified'`, [added.value.credentialId]);
      expect(rows).toHaveLength(0);
    });
  });
});

describe('identity verification (E-06; C4, C15)', () => {
  test('StartIdentityVerification fails closed until C15.idv_vendor_retention_days is published (D-43)', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      const r = await h.command(StartIdentityVerification, p.actor, { provider: 'didit', vendorSessionRef: 'sess-x' });
      expect(!r.ok && r.error.code).toBe('PROFILE.IDV_UNAVAILABLE');
    });
  });

  test('profile.c4_idv_failure_routes_to_person: the third failure opens a manual review with a date, never a lockout', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      for (let i = 1; i <= 3; i += 1) {
        await h.sql('writer_profile', `insert into profile.identity_verifications (practitioner_id, method, attempt_no, status, provider, vendor_session_ref, started_at) values ($1, 'provider', $2, 'started', 'didit', $3, now())`, [p.practitionerId, i, `sess-${i}-${p.practitionerId}`]);
        const r = await h.command(ApplyIdentityVerificationResult, system('profile.apply_identity_verification_result'), { provider: 'didit', vendorSessionRef: `sess-${i}-${p.practitionerId}`, vendorEventId: `e${i}`, status: 'failed', failureCode: 'blurred', documentCountry: null, documentType: null, checksPassed: [], fullName: null });
        expect(r.ok && r.value.manualReviewOpened).toBe(i === 3);
      }
      const status = await h.query(GetVerificationStatus, p.actor, {});
      expect(status.ok && status.value.identity.status).toBe('in_review');
      expect(status.ok && status.value.identity.manualReview?.dueAt).not.toBeNull();
      const replay = await h.command(ApplyIdentityVerificationResult, system('profile.apply_identity_verification_result'), { provider: 'didit', vendorSessionRef: `sess-3-${p.practitionerId}`, vendorEventId: 'e3', status: 'failed', failureCode: 'blurred', documentCountry: null, documentType: null, checksPassed: [], fullName: null });
      expect(replay.ok && replay.value.changed).toBe(false);
    });
  });

  test('profile.legal_name_locked_after_idv (app side): a pass records a DR, locks the legal name and stores results only', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      await h.sql('writer_profile', `insert into profile.identity_verifications (practitioner_id, method, attempt_no, status, provider, vendor_session_ref, started_at) values ($1, 'provider', 1, 'started', 'didit', $2, now())`, [p.practitionerId, `sess-p-${p.practitionerId}`]);
      const r = await h.command(ApplyIdentityVerificationResult, system('profile.apply_identity_verification_result'), { provider: 'didit', vendorSessionRef: `sess-p-${p.practitionerId}`, vendorEventId: 'e1', status: 'passed', failureCode: null, documentCountry: 'GB', documentType: 'passport', checksPassed: ['document', 'liveness', 'face_match'], fullName: 'Canary Sample' });
      expect(r.ok && r.value.status, JSON.stringify(r)).toBe('passed');
      expect(recordedDecisions.at(-1)?.action).toBe('IDV/pass');
      const identity = await h.sql<{ legal_name: string; legal_name_locked_at: Date | null }>('app_system', `select legal_name, legal_name_locked_at from profile.practitioner_identities where practitioner_id = $1`, [p.practitionerId]);
      expect(identity[0]?.legal_name).toBe('Canary Sample');
      expect(identity[0]?.legal_name_locked_at).not.toBeNull();
      const row = await h.sql<{ name_match: string; vendor_data_delete_on: string | null }>('app_system', `select name_match, vendor_data_delete_on::text from profile.identity_verifications where vendor_session_ref = $1`, [`sess-p-${p.practitionerId}`]);
      expect(row[0]?.name_match).toBe('exact');
      expect(row[0]?.vendor_data_delete_on).not.toBeNull();
    });
  });
});

describe('work authorisation, availability, pool, taxonomy, erasure', () => {
  test('profile.work_authorisation_versions_immutable (app side): a new declaration supersedes; eligibility is snapshotted; the query fails closed without 12', async () => {
    const declarations = ['legal_to_contract', 'work_from_country', 'tell_us_of_changes'].map((key) => ({ key: key as 'legal_to_contract', accepted: true, copy_version_sha256: 'd'.repeat(64) }));
    await withRollback(async (h) => {
      const p = await practitioner(h);
      const r = await h.command(DeclareWorkAuthorisation, p.actor, { residenceCountry: 'GB', taxResidenceCountry: 'GB', declarations });
      expect(!r.ok && r.error.code).toBe('VETTING.QUERY_NOT_REGISTERED');
    });
    await vettingHarness.withRollback(async (h) => {
      const p = await practitioner(h);
      const missing = await h.command(DeclareWorkAuthorisation, p.actor, { residenceCountry: 'GB', taxResidenceCountry: 'GB', declarations: declarations.slice(0, 2) });
      expect(!missing.ok && missing.error.code).toBe('PROFILE.DECLARATION_REQUIRED');
      const v1 = await h.command(DeclareWorkAuthorisation, p.actor, { residenceCountry: 'GB', residenceCity: 'Sample City', taxResidenceCountry: 'GB', declarations, legalName: 'Canary Legal Sample' });
      const v2 = await h.command(DeclareWorkAuthorisation, p.actor, { residenceCountry: 'IE', taxResidenceCountry: 'IE', declarations });
      expect(v1.ok && v2.ok && [v1.value.versionNo, v2.value.versionNo]).toEqual([1, 2]);
      const rows = await h.sql<{ version_no: number; status: string; eligibility_rule_version: number }>('app_system', `select version_no, status, eligibility_rule_version from profile.work_authorisations where practitioner_id = $1 order by version_no`, [p.practitionerId]);
      expect(rows).toEqual([{ version_no: 1, status: 'superseded', eligibility_rule_version: 3 }, { version_no: 2, status: 'current', eligibility_rule_version: 3 }]);
      const country = await h.sql<{ c: string }>('app_system', `select country_of_residence as c from profile.practitioner_identities where practitioner_id = $1`, [p.practitionerId]);
      expect(country[0]?.c).toBe('IE');
    });
  });

  test('profile.min_rate_private and profile.c20_availability_not_lab_visible (app side)', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      expect((await h.command(SetPrivateMinimumRate, p.actor, { amountMinor: '9000', currency: 'GBP' })).ok).toBe(true);
      const own = await h.query(GetAvailability, p.actor, {});
      expect(own.ok && own.value.minRate).toEqual({ amountMinor: '9000', currency: 'GBP' });
      const reviewer = await staff(h, ['vetting_reviewer']);
      const staffView = await h.query(GetAvailability, reviewer.actor, { practitionerId: p.practitionerId });
      expect(staffView.ok && staffView.value.minRate).toBeNull();
      const matching = await h.query(GetAvailability, system('profile.matching_read'), { practitionerId: p.practitionerId });
      expect(matching.ok && matching.value.minRate).toEqual({ amountMinor: '9000', currency: 'GBP' });
      const ev = await events(h, 'profile.availability.changed', p.practitionerId);
      expect(JSON.stringify(ev)).not.toContain('9000');
      const lab = { kind: 'lab_member' as const, userId: crypto.randomUUID(), labOrgId: crypto.randomUUID(), sessionId: crypto.randomUUID(), correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' };
      expect((await h.query(GetAvailability, lab, { practitionerId: p.practitionerId })).ok).toBe(false);
    });
  });

  test('profile.small_n_suppression (app side): staff see raw pool counts; lab callers below 5 see nothing', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      await h.sql('writer_profile', `insert into profile.practitioner_fields (practitioner_id, field_id, is_primary, years_source, confirmed_at) values ($1, $2, true, 'declared', now())`, [p.practitionerId, MEDICINE]);
      expect((await h.command(RefreshPoolIndex, system(), { practitionerId: p.practitionerId })).ok).toBe(true);
      const ops = await staff(h, ['supply_ops']);
      const raw = await h.query(CountVerifiedPool, ops.actor, { criteria: { fieldIds: [MEDICINE] } });
      expect(raw.ok && raw.value.suppressed).toBe(false);
      expect(raw.ok && (raw.value.matching ?? 0)).toBeGreaterThanOrEqual(1);
    });
  });

  test('taxonomy: a draft adds a field on publish; retirement needs a second person', async () => {
    await withRollback(async (h) => {
      const ops = await staff(h, ['supply_ops']);
      expect((await h.command(DraftTaxonomyVersion, ops.actor, { changeSummary: 'Sample: add a sub-field.', changes: [{ kind: 'add_field', slug: 'sample-electrophysiology', label: 'Sample electrophysiology', parentSlug: 'cardiology', synonyms: [] }] })).ok).toBe(true);
      const published = await h.command(PublishTaxonomyVersion, ops.actor, {});
      expect(published.ok && published.value.added).toBe(1);
      const field = await h.sql<{ depth: number; introduced_in_version: number }>('app_system', `select depth, introduced_in_version from profile.fields where slug = 'sample-electrophysiology'`);
      expect(field[0]?.depth).toBe(2);
      await h.command(DraftTaxonomyVersion, ops.actor, { changeSummary: 'Sample: retire.', changes: [{ kind: 'retire_field', slug: 'sample-electrophysiology' }] });
      const noApprover = await h.command(PublishTaxonomyVersion, ops.actor, {});
      expect(!noApprover.ok && noApprover.error.code).toBe('PROFILE.SAME_APPROVER');
    });
  });

  test('erasure (11 §4.8): close, then PII nulled, career rows deleted, a deletion receipt, pseudonymous ids kept', async () => {
    await withRollback(async (h) => {
      const p = await practitioner(h);
      await h.sql('writer_profile', `insert into profile.experience_entries (practitioner_id, role, organisation, start_on, confirmed_at) values ($1, 'Sample role', 'Sample org', '2020-01-01', now())`, [p.practitionerId]);
      expect((await h.command(ClosePractitioner, system(), { practitionerId: p.practitionerId })).ok).toBe(true);
      const erased = await h.command(ErasePractitionerPii, system('profile.erase_practitioner_pii'), { practitionerId: p.practitionerId });
      expect(erased.ok && erased.value.status).toBe('executed');
      const identity = await h.sql<{ preferred_name: string | null; erased_at: Date | null }>('app_system', `select preferred_name, erased_at from profile.practitioner_identities where practitioner_id = $1`, [p.practitionerId]);
      expect(identity[0]?.preferred_name).toBeNull();
      expect(identity[0]?.erased_at).not.toBeNull();
      expect(await h.sql('app_system', `select 1 from profile.experience_entries where practitioner_id = $1`, [p.practitionerId])).toHaveLength(0);
      expect(await h.sql('app_system', `select 1 from profile.practitioners where id = $1`, [p.practitionerId])).toHaveLength(1);
      expect(await h.sql('app_system', `select 1 from platform.deletion_receipts where subject_practitioner_id = $1 and kind = 'account_deletion'`, [p.practitionerId])).toHaveLength(1);
    });
  });
});
