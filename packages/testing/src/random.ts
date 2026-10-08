/**
 * Seeded randomness for tests (33 §7.3: randomness from a seeded PRNG, never Math.random).
 */
import type { RandomSource } from '@pantheons/kernel';

/** mulberry32: small, fast, deterministic. Not for secrets. */
export function seededRandom(seed: number): RandomSource & { next(): number } {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    bytes(length) {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) out[i] = Math.floor(next() * 256);
      return out;
    },
  };
}
