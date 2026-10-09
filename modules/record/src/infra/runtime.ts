/**
 * The module's port holder. Commands run inside `executeCommand`, which carries no module ports, so the composition
 * root calls `configureRecord(ports)` once per isolate (apps/web/src/server/record-runtime.ts) and tests call it with
 * fakes. Unconfigured ports fail closed: signing reports RECORD.NO_ACTIVE_SIGNING_KEY, share links cannot be created.
 */
import { webCryptoRandom, type ArtifactSigner } from '@pantheons/kernel';
import type { RecordPorts, TokenCipher } from '../domain/ports';

const failingSigner: ArtifactSigner = {
  sign: () => Promise.reject(new Error('RECORD.NO_ACTIVE_SIGNING_KEY: no record signing key configured')),
  verify: () => Promise.resolve(false),
};

const failingCipher: TokenCipher = {
  encrypt: () => Promise.reject(new Error('KEK_SECRETS not configured (fails closed)')),
  decrypt: () => Promise.reject(new Error('KEK_SECRETS not configured (fails closed)')),
};

async function webSha256(data: Uint8Array | string): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer));
}

let ports: RecordPorts = {
  signer: failingSigner,
  random: webCryptoRandom,
  tokens: failingCipher,
  pdf: null,
  documents: null,
  sha256: webSha256,
};
let configured = false;

export function configureRecord(next: Partial<RecordPorts>): void {
  ports = { ...ports, ...next };
  configured = true;
}

export function recordPorts(): RecordPorts {
  return ports;
}

export function isRecordConfigured(): boolean {
  return configured;
}

export { webSha256 };
