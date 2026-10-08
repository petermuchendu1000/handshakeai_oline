/**
 * Correlation IDs (33 §8.3): a UUIDv7 per inbound request, returned as `x-correlation-id`.
 * An inbound `x-correlation-id` is accepted only on `/api/jobs/*` with a valid job token; the
 * job-token check does not exist yet, so every inbound value is ignored for now.
 */

export const CORRELATION_HEADER = 'x-correlation-id';

/** RFC 9562 UUID version 7: 48-bit Unix ms timestamp, version, 74 random bits, variant. */
export function uuidV7(nowMs: number = Date.now(), random?: Uint8Array): string {
  const bytes = new Uint8Array(16);
  const rand = random ?? crypto.getRandomValues(new Uint8Array(10));
  if (rand.length < 10) throw new RangeError('uuidV7 needs 10 random bytes');
  const ts = Math.max(0, Math.floor(nowMs));
  // 48-bit big-endian timestamp (bit operations are 32-bit, so split high and low parts).
  const high = Math.floor(ts / 2 ** 32);
  const low = ts >>> 0;
  bytes[0] = (high >>> 8) & 0xff;
  bytes[1] = high & 0xff;
  bytes[2] = (low >>> 24) & 0xff;
  bytes[3] = (low >>> 16) & 0xff;
  bytes[4] = (low >>> 8) & 0xff;
  bytes[5] = low & 0xff;
  bytes[6] = 0x70 | ((rand[0] ?? 0) & 0x0f);
  bytes[7] = rand[1] ?? 0;
  bytes[8] = 0x80 | ((rand[2] ?? 0) & 0x3f);
  for (let i = 9; i < 16; i += 1) bytes[i] = rand[i - 6] ?? 0;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isUuidV7(value: string): boolean {
  return UUID_V7.test(value);
}
