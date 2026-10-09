/**
 * The weekly QA-of-ops decision sample (25 §2.2.30, A-01 §5): a reproducible draw from a seed (mulberry32), so a
 * lead or auditor can redraw the same sample. Pure.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `size` distinct items, chosen by a seeded Fisher–Yates over a sorted copy (input order does not matter). */
export function drawSample<T extends string>(population: readonly T[], size: number, seed: number): T[] {
  const pool = [...new Set(population)].sort();
  const rand = mulberry32(seed);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j] as T, pool[i] as T];
  }
  return pool.slice(0, Math.max(0, Math.min(size, pool.length)));
}
