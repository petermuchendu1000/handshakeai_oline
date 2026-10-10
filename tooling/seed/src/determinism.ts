/**
 * Determinism for the seeder (33 §3.5 "Deterministic"): one fixed seed drives a seeded PRNG and an injected
 * clock, and every id is a UUIDv7 built from that clock and PRNG. The same profile therefore produces the same
 * ids on every machine and in CI, which is what lets screenshots, e2e assertions and docs cite a fixed id.
 */
import { instantFromEpochMs, toEpochMs, uuidV7FromParts, type Clock, type Instant } from '@pantheons/kernel';

/** xoshiro128** — small, fast, and stable across Node versions (Math.random is not reproducible). */
export class SeededPrng {
  private s: [number, number, number, number];

  constructor(seed: string) {
    // SplitMix-ish expansion of the seed string into four non-zero words.
    let h = 2166136261 >>> 0;
    for (const ch of seed) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 16777619) >>> 0;
    }
    const next = (): number => {
      h = (h + 0x9e3779b9) >>> 0;
      let z = h;
      z = Math.imul(z ^ (z >>> 16), 0x21f0aaad) >>> 0;
      z = Math.imul(z ^ (z >>> 15), 0x735a2d97) >>> 0;
      return (z ^ (z >>> 15)) >>> 0;
    };
    this.s = [next() || 1, next() || 2, next() || 3, next() || 4];
  }

  /** Next uint32 (xoshiro128** step). */
  u32(): number {
    const rot = (x: number, k: number): number => ((x << k) | (x >>> (32 - k))) >>> 0;
    const [s0, s1, s2, s3] = this.s;
    const result = Math.imul(rot(Math.imul(s1, 5) >>> 0, 7) >>> 0, 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    const n2 = (s2 ^ s0) >>> 0;
    const n3 = (s3 ^ s1) >>> 0;
    this.s = [(s0 ^ n3) >>> 0, (s1 ^ n2) >>> 0, (n2 ^ t) >>> 0, rot(n3, 11)];
    return result >>> 0;
  }

  bytes(n: number): Uint8Array {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) out[i] = this.u32() & 0xff;
    return out;
  }

  /** A deterministic lowercase hex string of `chars` characters (e-mail/IP hashes, content digests). */
  hex(chars: number): string {
    let out = '';
    while (out.length < chars) out += (this.u32() >>> 0).toString(16).padStart(8, '0');
    return out.slice(0, chars);
  }
}

/**
 * The seeder's clock. It starts at a fixed instant and advances by `tickMs` on every read, so ordering is
 * reproducible and UUIDv7s sort in creation order. Commands see it through `CommandEnvironment.clock`; the
 * database's own `now()` is still real time (33 §3.5 accepts that: only ids and ordering must be reproducible).
 */
export class SeedClock implements Clock {
  private ms: number;

  constructor(
    startIso: string,
    private readonly tickMs = 1000,
  ) {
    this.ms = Date.parse(startIso);
  }

  now(): Instant {
    this.ms += this.tickMs;
    return instantFromEpochMs(this.ms);
  }

  /** The current instant without advancing (for `closedAt`-style inputs that must match a prior id). */
  peek(): Instant {
    return instantFromEpochMs(this.ms);
  }

  advance(ms: number): void {
    this.ms += ms;
  }
}

/**
 * A **stable** id for a named thing (a persona, mostly): UUIDv7-shaped, derived only from the run seed and the
 * name, never from the clock. `newId()` is fine for rows a run creates fresh, but anything the seeder has to find
 * again in a database another agent half-wiped needs an id that is the same on every run — otherwise the second
 * run inserts a second row and collides on whatever natural key the table has (`auth.users.email`).
 */
export function stableId(seed: string, name: string): string {
  const prng = new SeededPrng(`${seed}::${name}`);
  // A fixed timestamp prefix keeps the value sortable and valid as a v7 without making it depend on the clock.
  return uuidV7FromParts(Date.parse('2026-01-01T00:00:00.000Z'), prng.bytes(10));
}

/** Ids for the seeder: UUIDv7 from the injected clock plus the seeded PRNG (never `crypto.randomUUID`). */
export function seedIds(clock: SeedClock, prng: SeededPrng): { newId: () => string } {
  return { newId: () => uuidV7FromParts(toEpochMs(clock.now()), prng.bytes(10)) };
}
