/**
 * Fakes of every profile port for tests and for a local stack without provider credentials (37 §8). They return
 * results only: no images, no URLs to images (C15).
 */
import type { CvMimeType } from '../domain/cv';
import type { CredentialMatchV1 } from '../domain/credentials';
import type { NormalisedIdvResult } from '../domain/identity';
import type { CredentialRegistry, CvParser, FileStore, IdentityVerifier, IdvFlow, IdvWebhook, RegistryClaim, SecretBox } from '../domain/ports';

export class FakeCvParser implements CvParser {
  readonly version = 'fake:cv-v1';
  calls = 0;
  constructor(
    private readonly outcome: { ok: true; payload: unknown } | { ok: false; failure: 'no_text_layer' | 'timeout' | 'provider_error' },
    readonly noTrainingTerms = true,
  ) {}
  async parse(_file: { bytes: Uint8Array; mimeType: CvMimeType; fileName: string }) {
    this.calls += 1;
    return this.outcome;
  }
}

export class FakeIdentityVerifier implements IdentityVerifier {
  readonly provider = 'didit' as const;
  readonly sessions: string[] = [];
  readonly deleted: { ref: string; erasure: boolean }[] = [];
  results = new Map<string, NormalisedIdvResult>();
  constructor(
    private readonly options: { configured?: boolean; documentOnly?: boolean; webhookSecret?: string } = {},
  ) {}
  supports(flow: IdvFlow): boolean {
    return (this.options.configured ?? true) && (flow === 'standard' || (this.options.documentOnly ?? false));
  }
  async startSession(input: { practitionerRef: string; callbackUrl: string; flow: IdvFlow; language: string }) {
    if (!(this.options.configured ?? true)) return { ok: false as const, failure: 'not_configured' as const };
    const ref = `fake-session-${this.sessions.length + 1}-${input.practitionerRef.slice(0, 8)}`;
    this.sessions.push(ref);
    return { ok: true as const, sessionRef: ref, hostedUrl: `https://verify.example.invalid/session/${ref}` };
  }
  async getResult(sessionRef: string) {
    const r = this.results.get(sessionRef);
    return r ? { ok: true as const, result: r } : { ok: false as const, failure: 'not_found' as const };
  }
  async verifyWebhook(rawBody: string, headers: { get(name: string): string | null }, _now: number) {
    if (headers.get('x-fake-signature') !== (this.options.webhookSecret ?? 'fake-secret')) return { ok: false as const, failure: 'signature' as const };
    const body = JSON.parse(rawBody) as { session_id: string; event_id: string | null; result: NormalisedIdvResult };
    const webhook: IdvWebhook = { sessionRef: body.session_id, eventId: body.event_id, result: body.result };
    return { ok: true as const, webhook };
  }
  async deleteSubjectData(sessionRef: string, options: { erasure: boolean; instructionId: string }) {
    this.deleted.push({ ref: sessionRef, erasure: options.erasure });
    return { ok: true as const };
  }
}

export class FakeRegistry implements CredentialRegistry {
  constructor(
    readonly adapterKey: string,
    private readonly answer: { match: CredentialMatchV1 } | { unavailable: true },
  ) {}
  async lookup(_claim: RegistryClaim) {
    if ('unavailable' in this.answer) return { ok: false as const, failure: 'unavailable' as const };
    return { ok: true as const, match: this.answer.match, registryCheckedAt: null, snapshot: { bytes: new TextEncoder().encode('{"fake":true}'), contentType: 'application/json' } };
  }
  async health() {
    return { ok: !('unavailable' in this.answer), latencyMs: 10 };
  }
}

export class MemoryFileStore implements FileStore {
  readonly objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(bucket: string, path: string, bytes: Uint8Array, contentType: string) {
    this.objects.set(`${bucket}/${path}`, { bytes, contentType });
  }
  async get(bucket: string, path: string) {
    return this.objects.get(`${bucket}/${path}`)?.bytes ?? null;
  }
  async remove(bucket: string, path: string) {
    this.objects.delete(`${bucket}/${path}`);
  }
}

/** Reversible, NOT secret: for tests only. */
export class FakeSecretBox implements SecretBox {
  async encrypt(plaintext: string) {
    return new TextEncoder().encode(`fake:${plaintext}`);
  }
  async decrypt(ciphertext: Uint8Array) {
    return new TextDecoder().decode(ciphertext).replace(/^fake:/, '');
  }
  async hmac(text: string) {
    let h = 0;
    for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return h.toString(16).padStart(8, '0').repeat(8);
  }
}
