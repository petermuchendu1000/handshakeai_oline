/**
 * The module's port holder: `executeCommand` carries no module ports, so the composition root calls
 * `configureLedger(ports)` once per isolate (apps/web/src/server/ledger-runtime.ts) and tests call it with fakes.
 */
import type { ArtifactSigner } from '@pantheons/kernel';
import type { LedgerPorts } from '../domain/ports';

const failingSigner: ArtifactSigner = {
  sign: () => Promise.reject(new Error('LEDGER.NO_ACTIVE_SIGNING_KEY: no artifact signing key configured')),
  verify: () => Promise.resolve(false),
};

export async function webSha256(data: Uint8Array | string): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer));
}

let ports: LedgerPorts = { signer: failingSigner, pdf: null, store: null, sha256: webSha256, release: 'unknown' };

export function configureLedger(next: Partial<LedgerPorts>): void {
  ports = { ...ports, ...next };
}

export function ledgerPorts(): LedgerPorts {
  return ports;
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const d = await ports.sha256(data);
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}
