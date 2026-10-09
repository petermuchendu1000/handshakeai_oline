/**
 * Seeded PRNG for the item-cluster bootstrap (16 §4.8.6, §4.8.12): xoshiro128** (Blackman and Vigna, "Scrambled
 * linear pseudorandom number generators", ACM TOMS 47(4), 2021; reference code prng.di.unimi.it/xoshiro128starstar.c)
 * with Lemire's multiply-shift bounded integers with rejection (Lemire, "Fast random integer generation in an
 * interval", ACM TOMACS 29(1), 2019). Same seed ⇒ same sequence on every runtime (only 32-bit integer ops).
 */
import { sha256, utf8 } from '../crypto';

/** Fixed non-zero state used when a seed would produce the all-zero state (16 §4.8.12). */
const NON_ZERO_STATE: readonly [number, number, number, number] = [0x9e3779b9, 0x243f6a88, 0xb7e15162, 0x0badf00d];

const rotl = (x: number, k: number): number => ((x << k) | (x >>> (32 - k))) >>> 0;

export class Xoshiro128StarStar {
  readonly #s: Uint32Array;

  constructor(state: readonly [number, number, number, number]) {
    const s = state.every((w) => w >>> 0 === 0) ? NON_ZERO_STATE : state;
    this.#s = new Uint32Array(s.map((w) => w >>> 0));
  }

  /** Next uint32. */
  nextUint32(): number {
    const s = this.#s;
    const s0 = s[0] as number;
    const s1 = s[1] as number;
    const result = Math.imul(rotl(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    s[2] = (s[2] as number) ^ s0;
    s[3] = (s[3] as number) ^ s1;
    s[1] = s1 ^ (s[2] as number);
    s[0] = s0 ^ (s[3] as number);
    s[2] = (s[2] as number) ^ t;
    s[3] = rotl(s[3] as number, 11);
    return result;
  }

  /** Uniform integer in [0, n) by Lemire's method (n ≤ 2^32 − 1). */
  boundedInt(n: number): number {
    if (!Number.isInteger(n) || n < 1 || n > 0xffffffff) throw new RangeError(`bound ${n} out of range`);
    let x = this.nextUint32();
    let { hi, lo } = mul32(x, n);
    if (lo < n) {
      const threshold = (0x100000000 - n) % n;
      while (lo < threshold) {
        x = this.nextUint32();
        ({ hi, lo } = mul32(x, n));
      }
    }
    return hi;
  }
}

/** Full 64-bit product of two uint32 as {hi, lo} uint32 halves (exact; no floating rounding). */
export function mul32(a: number, b: number): { hi: number; lo: number } {
  const aLo = a & 0xffff;
  const aHi = a >>> 16;
  const bLo = b & 0xffff;
  const bHi = b >>> 16;
  const ll = aLo * bLo;
  const lh = aLo * bHi;
  const hl = aHi * bLo;
  const hh = aHi * bHi;
  const mid = (ll >>> 16) + (lh & 0xffff) + (hl & 0xffff);
  const lo = ((mid & 0xffff) << 16 | (ll & 0xffff)) >>> 0;
  const hi = (hh + (lh >>> 16) + (hl >>> 16) + (mid >>> 16)) >>> 0;
  return { hi, lo };
}

/**
 * Seed = first 16 bytes of SHA-256(`run_id|scope_key|spec_sha256`) as four big-endian uint32 words (16 §4.8.12).
 * [decided in build: the method names the bytes but not the word order; big-endian, recorded in the method note.]
 */
export function seedWords(runId: string, scopeKey: string, specSha256: string): [number, number, number, number] {
  const digest = sha256(utf8(`${runId}|${scopeKey}|${specSha256}`));
  const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  return [view.getUint32(0), view.getUint32(4), view.getUint32(8), view.getUint32(12)];
}

export function seedHex(words: readonly [number, number, number, number]): string {
  return words.map((w) => (w >>> 0).toString(16).padStart(8, '0')).join('');
}

export function prngFor(runId: string, scopeKey: string, specSha256: string): Xoshiro128StarStar {
  return new Xoshiro128StarStar(seedWords(runId, scopeKey, specSha256));
}
