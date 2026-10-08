/**
 * Crockford base32 (00 §3.2, §3.3): alphabet without I, L, O, U; case-insensitive on input,
 * upper-case on display.
 */
export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const DECODE: ReadonlyMap<string, number> = new Map(
  [...CROCKFORD_ALPHABET].map((ch, i) => [ch, i] as const),
);

/** Character class for a regular expression, upper case only. */
export const CROCKFORD_CLASS = '[0-9A-HJKMNP-TV-Z]';

/** Encodes a non-negative bigint as exactly `length` Crockford characters (most significant first). */
export function encodeBigInt(value: bigint, length: number): string {
  if (value < 0n) throw new RangeError('Crockford encoding needs a non-negative value');
  let n = value;
  const out: string[] = new Array<string>(length);
  for (let i = length - 1; i >= 0; i -= 1) {
    out[i] = CROCKFORD_ALPHABET[Number(n & 31n)] ?? '0';
    n >>= 5n;
  }
  if (n !== 0n) throw new RangeError(`Value does not fit in ${length} Crockford characters`);
  return out.join('');
}

/** Strict decoding: case-insensitive, rejects characters outside the alphabet. */
export function decodeBigInt(text: string): bigint | null {
  let n = 0n;
  for (const ch of text.toUpperCase()) {
    const digit = DECODE.get(ch);
    if (digit === undefined) return null;
    n = (n << 5n) | BigInt(digit);
  }
  return n;
}

/**
 * Normalises a code a person typed: upper case, drops hyphens and spaces, and applies Crockford's
 * decoding aliases (I and L read as 1, O as 0). Used for verify codes and reference codes only;
 * typed IDs are machine-produced and decoded strictly.
 */
export function normaliseHumanCode(text: string): string {
  return text
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
}

/** Encodes random bytes as `length` Crockford characters (5 bits each). */
export function randomCrockford(bytes: Uint8Array, length: number): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  const bits = BigInt(length * 5);
  return encodeBigInt(n & ((1n << bits) - 1n), length);
}
