/**
 * The module's port holder: `executeCommand` carries no module ports, so the composition root calls
 * `configureContent(ports)` once per isolate (apps/web/src/server/content-runtime.ts) and tests call it with fakes.
 * Every port starts null and the callers that need one fail closed (`CONTENT.DEPENDENCY_UNAVAILABLE`).
 */
import type { ContentPorts } from '../domain/ports';

let ports: ContentPorts = { source: null, cache: null, botCheck: null, nda: null, hasher: null };

export function configureContent(next: Partial<ContentPorts>): void {
  ports = { ...ports, ...next };
}

export function contentPorts(): ContentPorts {
  return ports;
}

export async function sha256Hex(data: string): Promise<string> {
  const bytes = new TextEncoder().encode(data);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Best-effort ISR revalidation (23 §8): a failure never fails the command; pages expire on their max-age. */
export async function revalidate(tags: readonly string[]): Promise<void> {
  const cache = ports.cache;
  if (!cache || tags.length === 0) return;
  try {
    await cache.revalidateTags([...new Set(tags)]);
  } catch {
    // Pages fall back to their max-age (short for gated and figure pages).
  }
}
