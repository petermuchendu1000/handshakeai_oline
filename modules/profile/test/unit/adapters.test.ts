/**
 * Provider adapters with injected fetch (L1): Workers AI CV parsing (ADR-0012), Didit sessions, webhook signatures and
 * the C15 result mapping, envelope encryption of credential numbers.
 */
import { describe, expect, test } from 'vitest';
import { diditCanonicalJson, DiditIdentityVerifier, failureFromRisks, normaliseDidit, verifyDiditSignature } from '../../src/infra/didit';
import type { FetchLike } from '../../src/infra/http';
import { WebCryptoSecretBox } from '../../src/infra/secret-box';
import { toCvParseV1, WorkersAiCvParser, WORKERS_AI_CV_MODEL } from '../../src/infra/workers-ai-cv-parser';
import { cvParseV1Schema } from '../../src/domain/cv';

const enc = new TextEncoder();
async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function response(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0) };
}

describe('Workers AI CvParser', () => {
  test('profile.c15_cv_parse_adapter_requires_no_training_terms: the adapter declares the no-training terms', () => {
    const p = new WorkersAiCvParser({ accountId: 'acc', apiToken: 't' });
    expect(p.noTrainingTerms).toBe(true);
    expect(p.version).toBe(`cloudflare-workers-ai:${WORKERS_AI_CV_MODEL}:cv-v1`);
  });

  test('toMarkdown then JSON Mode; the output validates as CvParseV1', async () => {
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url, init) => {
      calls.push(url);
      if (url.endsWith('/tomarkdown')) return response(200, { success: true, result: [{ format: 'markdown', data: '# Sample CV\n\nSample Consultant at Sample Hospital since 2019. Fluent in English. Cardiology.' }] });
      const body = JSON.parse(String(init?.body)) as { response_format: { type: string } };
      expect(body.response_format.type).toBe('json_schema');
      return response(200, { success: true, result: { response: { headline: { role: 'Sample Consultant', organisation: 'Sample Hospital', confidence: 'high' }, experience: [{ role: 'Sample Consultant', organisation: 'Sample Hospital', start: '2019', end: null, is_current: true, confidence: 'high' }], education: [], fields: [{ label: 'Cardiology', confidence: 'medium' }], languages: [{ code: 'EN', level: 'fluent', confidence: 'high' }] } } });
    };
    const p = new WorkersAiCvParser({ accountId: 'acc', apiToken: 't' }, fetchFn);
    const out = await p.parse({ bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]), mimeType: 'application/pdf', fileName: 'cv.pdf' });
    expect(out.ok).toBe(true);
    if (out.ok) expect(cvParseV1Schema.safeParse(out.payload).success).toBe(true);
    expect(calls[0]).toBe('https://api.cloudflare.com/client/v4/accounts/acc/ai/tomarkdown');
    expect(calls[1]).toBe(`https://api.cloudflare.com/client/v4/accounts/acc/ai/run/${WORKERS_AI_CV_MODEL}`);
  });

  test('a scanned image (no text layer) is no_text_layer; a provider error is provider_error', async () => {
    const empty: FetchLike = async () => response(200, { success: true, result: [{ format: 'markdown', data: '   ' }] });
    expect(await new WorkersAiCvParser({ accountId: 'a', apiToken: 't' }, empty).parse({ bytes: new Uint8Array(4), mimeType: 'application/pdf', fileName: 'x.pdf' })).toEqual({ ok: false, failure: 'no_text_layer' });
    const down: FetchLike = async () => response(500, {});
    expect(await new WorkersAiCvParser({ accountId: 'a', apiToken: 't' }, down).parse({ bytes: new Uint8Array(4), mimeType: 'application/pdf', fileName: 'x.pdf' })).toEqual({ ok: false, failure: 'provider_error' });
  });

  test('the mapping never invents values: unknown shapes become empty lists', () => {
    expect(toCvParseV1({ experience: [{ role: 'x' }], languages: [{ code: 'english', level: 'fluent' }] })).toEqual({ schemaVersion: 1, headline: null, experience: [], education: [], fields: [], languages: [] });
  });
});

describe('Didit IdentityVerifier', () => {
  const secret = 'whsec_test_secret_value_for_unit_tests';

  test('X-Signature over the raw body and X-Signature-V2 over the canonical JSON both verify; stale or forged fail', async () => {
    const body = JSON.stringify({ session_id: 's1', status: 'Approved', webhook_type: 'status.updated', event_id: 'e1', created_at: 1 });
    const now = 1_800_000_000;
    const raw = await hmac(secret, body);
    const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });
    expect(await verifyDiditSignature(body, h({ 'x-signature': raw, 'x-timestamp': String(now) }), secret, now)).toBe('ok');
    const v2 = await hmac(secret, diditCanonicalJson(JSON.parse(body)));
    expect(await verifyDiditSignature(body.replace('{', '{ '), h({ 'x-signature-v2': v2, 'x-timestamp': String(now) }), secret, now)).toBe('ok');
    expect(await verifyDiditSignature(body, h({ 'x-signature': raw, 'x-timestamp': String(now - 301) }), secret, now)).toBe('stale');
    expect(await verifyDiditSignature(body, h({ 'x-signature': '0'.repeat(64), 'x-timestamp': String(now) }), secret, now)).toBe('signature');
  });

  test('profile.c15_no_biometric_storage (adapter): the normalised result carries no image or URL', () => {
    const decision = {
      id_verifications: [{ status: 'Approved', document_type: 'Passport', issuing_state: 'ESP', full_name: 'Sample Person', front_image: 'https://x/img.jpg', portrait_image: 'https://x/p.jpg', document_number: 'X1', date_of_birth: '1990-01-01', warnings: [] }],
      liveness_checks: [{ status: 'Approved', reference_image: 'https://x/l.jpg', video_url: 'https://x/v.mp4', warnings: [] }],
      face_matches: [{ status: 'Approved', source_image: 'https://x/s.jpg', warnings: [] }],
    };
    const r = normaliseDidit('Approved', decision, 'e1');
    expect(r).toEqual({ status: 'passed', vendorEventId: 'e1', failureCode: null, documentCountry: 'ES', documentType: 'passport', checksPassed: ['document', 'liveness', 'face_match'], fullName: 'Sample Person' });
    expect(JSON.stringify(r)).not.toMatch(/https?:|image|video|1990|X1/);
  });

  test('declined decisions map risk codes to plain-language failure codes', () => {
    expect(failureFromRisks(['DOCUMENT_EXPIRED'])).toBe('document_expired');
    expect(failureFromRisks(['IMAGE_TOO_BLURRY'])).toBe('blurred');
    expect(failureFromRisks(['LOW_LIVENESS_SCORE'])).toBe('liveness_failed');
    expect(failureFromRisks(['LOW_FACE_MATCH_SIMILARITY'])).toBe('face_mismatch');
    expect(failureFromRisks(['SOMETHING_NEW'])).toBe('vendor_error');
    expect(normaliseDidit('Declined', { id_verifications: [{ status: 'Declined', warnings: [{ risk: 'IMAGE_TOO_DARK' }] }] }, null).failureCode).toBe('glare');
  });

  test('sessions use the v3 API with vendor_data; deletion never retains face embeddings', async () => {
    const seen: { url: string; body: unknown; method?: string }[] = [];
    const fetchFn: FetchLike = async (url, init) => {
      seen.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null, ...(init?.method ? { method: init.method } : {}) });
      if (url.endsWith('/v3/session/')) return response(201, { session_id: 'sess-1', url: 'https://verify.didit.me/session/abc', status: 'Not Started' });
      return response(200, { session_id: 'sess-1', face_retention_outcome: 'deleted' });
    };
    const v = new DiditIdentityVerifier({ apiKey: 'k', workflowId: 'wf', documentOnlyWorkflowId: null, webhookSecret: secret }, fetchFn);
    expect(v.supports('document_only')).toBe(false);
    expect(await v.startSession({ practitionerRef: 'prc-1', callbackUrl: 'https://app.example/verify', flow: 'standard', language: 'en-GB' })).toEqual({ ok: true, sessionRef: 'sess-1', hostedUrl: 'https://verify.didit.me/session/abc' });
    expect(seen[0]?.body).toMatchObject({ workflow_id: 'wf', vendor_data: 'prc-1', language: 'en' });
    expect(await v.deleteSubjectData('sess-1', { erasure: true, instructionId: 'profile:x' })).toEqual({ ok: true });
    expect(seen[1]).toMatchObject({ url: 'https://verification.didit.me/v3/session/sess-1/delete/', method: 'DELETE', body: { retain_face_embeddings: false, deletion_instruction: 'privacy_erasure' } });
    const unconfigured = new DiditIdentityVerifier({ apiKey: null, workflowId: null, documentOnlyWorkflowId: null, webhookSecret: null }, fetchFn);
    expect(await unconfigured.startSession({ practitionerRef: 'p', callbackUrl: 'https://x', flow: 'standard', language: 'en' })).toEqual({ ok: false, failure: 'not_configured' });
  });
});

describe('WebCryptoSecretBox (ADR-0017)', () => {
  const kek = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
  test('envelope encryption round-trips; the HMAC is stable and keyed', async () => {
    const box = new WebCryptoSecretBox({ KEK_PII_V1: kek }, 'p'.repeat(32));
    const c = await box.encrypt('A1234567');
    expect(new TextDecoder().decode(c)).not.toContain('A1234567');
    expect(await box.decrypt(c)).toBe('A1234567');
    expect(await box.hmac('x')).toBe(await box.hmac('x'));
    expect(await new WebCryptoSecretBox({ KEK_PII_V1: kek }, 'q'.repeat(32)).hmac('x')).not.toBe(await box.hmac('x'));
  });
  test('fails closed without a KEK or a pepper', () => {
    expect(() => new WebCryptoSecretBox({}, 'p'.repeat(32))).toThrow();
    expect(() => new WebCryptoSecretBox({ KEK_PII_V1: kek }, 'short')).toThrow();
  });
});
