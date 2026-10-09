/**
 * Flows with fake ports (L1): C15 parse terms, the order of guard → vendor session → command, webhook signature first,
 * credential numbers never reaching a command in clear.
 */
import { instantFromEpochMs, ok, type AnyQueryDescriptor, type CommandDefinition, type Result } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import { addCredential, handleIdentityWebhook, purgeVendorData, runCvParses, sniffMime, startIdentityCheck } from '../../src/flows/profile-flows';
import type { ProfileRuntime } from '../../src/flows/runtime';
import { FakeCvParser, FakeIdentityVerifier, FakeSecretBox, MemoryFileStore } from '../../src/infra/fake-adapters';

function runtime(over: Partial<ProfileRuntime> = {}, answers: Record<string, unknown> = {}) {
  const calls: { kind: 'command' | 'query'; name: string; input: unknown }[] = [];
  const rt: ProfileRuntime = {
    clock: { now: () => instantFromEpochMs(1_800_000_000_000) },
    cvParser: null,
    identity: null,
    registries: new Map(),
    files: new MemoryFileStore(),
    secrets: new FakeSecretBox(),
    appOrigin: 'https://app.example.invalid',
    command: async <TIn extends z.ZodType, TOut>(d: CommandDefinition<string, TIn, TOut>, _a: unknown, input: z.input<TIn>) => {
      calls.push({ kind: 'command', name: d.name, input });
      return (answers[d.name] ?? ok({ identityVerificationId: '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55', attemptNo: 1, status: 'parsed', recorded: true })) as Result<TOut>;
    },
    query: async <D extends AnyQueryDescriptor>(d: D, _a: unknown, input: unknown) => {
      calls.push({ kind: 'query', name: d.name, input });
      return (answers[d.name] ?? ok([])) as never;
    },
    ...over,
  };
  return { rt, calls };
}

const practitioner = { kind: 'practitioner' as const, userId: '0192f1c4-0000-7000-8000-000000000001', practitionerId: '0192f1c4-0000-7000-8000-000000000002', sessionId: '0192f1c4-0000-7000-8000-000000000003', correlationId: '0192f1c4-0000-7000-8000-000000000004', locale: 'en', timeZone: 'UTC' };

describe('CV parse job', () => {
  test('profile.c15_cv_parse_adapter_requires_no_training_terms: an adapter without the terms is refused before any call', async () => {
    const parser = new FakeCvParser({ ok: true, payload: {} }, false);
    const { rt, calls } = runtime({ cvParser: parser });
    const r = await runCvParses(rt, practitioner.correlationId);
    expect(r.ok).toBe(false);
    expect(parser.calls).toBe(0);
    expect(calls).toHaveLength(0);
  });

  test('parses each CV in the work list and applies the result as the system', async () => {
    const parser = new FakeCvParser({ ok: false, failure: 'no_text_layer' });
    const files = new MemoryFileStore();
    await files.put('cv-documents', 'p/x/cv.pdf', new Uint8Array([1]), 'application/pdf');
    const { rt, calls } = runtime({ cvParser: parser, files }, { 'profile.GetCvParseWork': ok([{ cvDocumentId: '0192f1c4-0000-7000-8000-00000000000a', bucket: 'cv-documents', objectPath: 'p/x/cv.pdf', mimeType: 'application/pdf' }]) });
    await runCvParses(rt, practitioner.correlationId);
    expect(parser.calls).toBe(1);
    expect(calls.find((c) => c.name === 'profile.ApplyCvParseResult')?.input).toMatchObject({ failureCode: 'no_text_layer', parserVersion: 'fake:cv-v1' });
  });
});

describe('identity flows', () => {
  test('the guard runs before a vendor session exists (no orphan sessions)', async () => {
    const idv = new FakeIdentityVerifier();
    const refused = { ok: false, error: { code: 'PROFILE.IDV_ATTEMPTS_EXHAUSTED', category: 'precondition', messageKey: '', refCode: 'ERR-AAAAAA' } };
    const { rt, calls } = runtime({ identity: idv }, { 'profile.CheckIdentityStart': refused });
    const r = await startIdentityCheck(rt, practitioner, { handoff: 'none' });
    expect(r.ok).toBe(false);
    expect(idv.sessions).toHaveLength(0);
    expect(calls.map((c) => c.name)).toEqual(['profile.CheckIdentityStart']);
  });

  test('a session is created and recorded when allowed', async () => {
    const idv = new FakeIdentityVerifier();
    const { rt, calls } = runtime({ identity: idv }, { 'profile.CheckIdentityStart': ok({ attemptNo: 1, retentionDays: 30 }) });
    const r = await startIdentityCheck(rt, practitioner, { handoff: 'qr_shown' });
    expect(r.ok).toBe(true);
    expect(idv.sessions).toHaveLength(1);
    expect(calls.at(-1)).toMatchObject({ name: 'profile.StartIdentityVerification', input: { provider: 'didit', handoff: 'qr_shown' } });
  });

  test('an unsigned webhook is refused before it is read; a signed one applies the normalised result', async () => {
    const idv = new FakeIdentityVerifier({ webhookSecret: 's3cret' });
    const { rt, calls } = runtime({ identity: idv });
    const body = JSON.stringify({ session_id: 'fake-session-1', event_id: 'e1', result: { status: 'passed', vendorEventId: 'e1', failureCode: null, documentCountry: 'GB', documentType: 'passport', checksPassed: ['document'], fullName: 'Sample Person' } });
    expect(await handleIdentityWebhook(rt, body, { get: () => null }, practitioner.correlationId)).toEqual({ status: 401, code: 'PROFILE.WEBHOOK_SIGNATURE_INVALID' });
    expect(calls).toHaveLength(0);
    const signed = await handleIdentityWebhook(rt, body, { get: (n) => (n === 'x-fake-signature' ? 's3cret' : null) }, practitioner.correlationId);
    expect(signed.status).toBe(200);
    expect(calls[0]).toMatchObject({ name: 'profile.ApplyIdentityVerificationResult', input: { vendorSessionRef: 'fake-session-1', status: 'passed', documentCountry: 'GB' } });
  });

  test('profile.c15_vendor_deletion_on_schedule (flow): due sessions are deleted at the vendor, then recorded', async () => {
    const idv = new FakeIdentityVerifier();
    const due = ok([{ identityVerificationId: '0192f1c4-0000-7000-8000-0000000000aa', provider: 'didit', vendorSessionRef: 'sess-9', status: 'passed', practitionerId: practitioner.practitionerId, erasure: true }]);
    const { rt, calls } = runtime({ identity: idv }, { 'profile.ListVendorDeletionsDue': due });
    const r = await purgeVendorData(rt, practitioner.correlationId);
    expect(r.ok).toBe(true);
    expect(idv.deleted).toEqual([{ ref: 'sess-9', erasure: true }]);
    expect(calls.at(-1)?.name).toBe('profile.RecordVendorDeletion');
  });
});

describe('credential numbers', () => {
  test('the command receives ciphertext and a keyed hash, never the number', async () => {
    const { rt, calls } = runtime();
    await addCredential(rt, practitioner, { credentialTypeId: '0192f2b0-0000-7000-8000-000000000201', credentialTypeCode: 'medical_licence', jurisdictionCode: 'US-CA', issuerName: 'Sample Board', number: 'A-123456', nameOnCredential: null, issuedOn: null, expiresOn: null, fieldId: null, documentFileId: null });
    const input = calls[0]?.input as { number: { ciphertextBase64: string; hmac: string; last4: string } };
    expect(JSON.stringify(input)).not.toContain('A-123456');
    expect(input.number.last4).toBe('3456');
    expect(input.number.hmac).toMatch(/^[0-9a-f]{64}$/);
  });

  test('magic-byte sniffing for uploads', () => {
    expect(sniffMime(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe('application/pdf');
    expect(sniffMime(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(sniffMime(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});
