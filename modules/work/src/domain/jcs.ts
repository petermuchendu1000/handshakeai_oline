/**
 * RFC 8785 JSON Canonicalization Scheme and its SHA-256, the hash a submission's answers carry (15 §4.6 step 1,
 * I4). The database checks the same hash with `standing.sha256_hex(standing.jcs(answers))`, and the workspace
 * computes it in the browser over the last-acknowledged draft, so "what the practitioner saw is exactly what is
 * submitted". Pure; the hash uses WebCrypto (present in Node 22, Workers and browsers).
 */

/** Canonical JSON text: object keys sorted by UTF-16 code units, ES number formatting, no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('JCS: non-finite numbers have no JSON form');
      // ES Number.prototype.toString is the RFC 8785 number serialisation; -0 serialises as 0.
      return Object.is(value, -0) ? '0' : JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
      const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
      entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
    }
    default:
      throw new TypeError(`JCS: ${typeof value} has no JSON form`);
  }
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => HEX[b] as string).join('');
}

/** `answers_sha256` (15 §2.2 work.submissions). */
export function answersSha256(answers: unknown): Promise<string> {
  return sha256Hex(canonicalJson(answers));
}
